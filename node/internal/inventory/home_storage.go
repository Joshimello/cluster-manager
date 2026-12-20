package inventory

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"os/user"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/Joshimello/cluster-manager/node/internal/protocol"
	"github.com/Joshimello/cluster-manager/node/internal/reconcile"
)

const (
	// A new pass starts this long after the previous one finished.
	homeStoragePassInterval = 5 * time.Minute
	// Large homes with millions of files take minutes to walk on a cold cache.
	homeStorageUserTimeout = 10 * time.Minute
	// The platform rejects heartbeats with more storage entries than this.
	homeStorageMaxEntries = 4096
)

type homeStorageCollector struct {
	workstationName, statePath string
	mu                         sync.Mutex
	running                    bool
	lastFinished               time.Time
	values                     map[string]protocol.UserStorage
}

func newHomeStorageCollector(name, path string) *homeStorageCollector {
	return &homeStorageCollector{workstationName: name, statePath: path, values: map[string]protocol.UserStorage{}}
}

// Disk scans run in the background, away from the heartbeat. Each heartbeat
// reports the latest result per user, which a pass updates one user at a time.
func (c *homeStorageCollector) snapshot(ctx context.Context) []protocol.UserStorage {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.running && time.Since(c.lastFinished) >= homeStoragePassInterval {
		c.running = true
		go func() {
			c.collect(ctx)
			c.mu.Lock()
			c.running, c.lastFinished = false, time.Now()
			c.mu.Unlock()
		}()
	}
	names := make([]string, 0, len(c.values))
	for name := range c.values {
		names = append(names, name)
	}
	sort.Strings(names)
	if len(names) > homeStorageMaxEntries {
		names = names[:homeStorageMaxEntries]
	}
	values := make([]protocol.UserStorage, 0, len(names))
	for _, name := range names {
		values = append(values, c.values[name])
	}
	return values
}

// collect scans every eligible home once, one at a time, and returns the
// results of this pass.
func (c *homeStorageCollector) collect(ctx context.Context) []protocol.UserStorage {
	state, err := reconcile.LoadManagedState(c.statePath)
	if err != nil || (c.workstationName != "" && state.WorkstationName != c.workstationName) {
		c.mu.Lock()
		c.values = map[string]protocol.UserStorage{}
		c.mu.Unlock()
		return nil
	}
	names := []string{}
	for name, managed := range state.Users {
		if managed.CreationPhase == "active" && managed.WorkstationID == state.WorkstationID && managed.WorkstationName == state.WorkstationName && managed.UID >= 20000 && managed.UID <= 59999 {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	eligible := make(map[string]bool, len(names))
	for _, name := range names {
		eligible[name] = true
	}
	c.mu.Lock()
	for name := range c.values {
		if !eligible[name] {
			delete(c.values, name)
		}
	}
	c.mu.Unlock()

	values := []protocol.UserStorage{}
	for _, name := range names {
		if ctx.Err() != nil {
			break
		}
		value := measureHome(ctx, name, state.Users[name])
		if ctx.Err() != nil {
			// Shutting down: an interrupted scan says nothing about the home.
			break
		}
		c.mu.Lock()
		c.values[name] = value
		c.mu.Unlock()
		values = append(values, value)
	}
	return values
}

func measureHome(ctx context.Context, name string, managed reconcile.ManagedUser) protocol.UserStorage {
	value := protocol.UserStorage{Username: name, UID: uint32(managed.UID), Status: "identity_mismatch"}
	account, err := user.Lookup(name)
	if err == nil && account.Uid == strconv.Itoa(managed.UID) && account.Gid == strconv.Itoa(managed.GID) && account.HomeDir == managed.HomeDirectory {
		info, statErr := os.Lstat(managed.HomeDirectory)
		if statErr == nil && info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
			if stat, ok := info.Sys().(*syscall.Stat_t); ok && stat.Uid == uint32(managed.UID) {
				value.Status = "scan_failed"
				scanContext, cancel := context.WithTimeout(ctx, homeStorageUserTimeout)
				bytes, scanErr := homeDiskBytes(scanContext, managed.HomeDirectory)
				cancel()
				if scanErr == nil {
					value.Bytes, value.Status = &bytes, "measured"
				}
			}
		}
	}
	value.ObservedAt = time.Now().UTC()
	return value
}

func homeDiskBytes(ctx context.Context, home string) (uint64, error) {
	// Allocated blocks, no following symlinks or crossing filesystem boundaries.
	name, args := lowPriority("du", "--summarize", "--block-size=1", "--one-file-system", "--", home)
	output, err := exec.CommandContext(ctx, name, args...).Output()
	if ctxErr := ctx.Err(); ctxErr != nil {
		return 0, ctxErr
	}
	// du exits non-zero when a file disappears mid-scan (checkpoints, temp
	// files) but still prints the total of everything else, which is accurate
	// enough for a usage figure.
	var exitErr *exec.ExitError
	if err != nil && !errors.As(err, &exitErr) {
		return 0, err
	}
	fields := strings.Fields(string(output))
	if len(fields) == 0 {
		if err != nil {
			return 0, err
		}
		return 0, errors.New("empty disk usage result")
	}
	return strconv.ParseUint(fields[0], 10, 64)
}

// lowPriority runs a command at idle I/O and lowest CPU priority when the
// tools exist, so scanning large homes does not slow down users' jobs. Both
// tools exec the command, so cancelling still kills it directly.
func lowPriority(name string, args ...string) (string, []string) {
	command := append([]string{name}, args...)
	if path, err := exec.LookPath("ionice"); err == nil {
		command = append([]string{path, "-c", "3"}, command...)
	}
	if path, err := exec.LookPath("nice"); err == nil {
		command = append([]string{path, "-n", "19"}, command...)
	}
	return command[0], command[1:]
}
