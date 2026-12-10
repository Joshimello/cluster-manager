package inventory

import (
	"context"
	"fmt"
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"crypto/sha256"
	"github.com/Joshimello/cluster-manager/node/internal/protocol"
	"github.com/Joshimello/cluster-manager/node/internal/reconcile"
)

type Simulated struct {
	localAccounts      map[string]reconcile.LocalAccount
	accountResults     map[string]reconcile.AccountResult
	accountIncarnation uint64
	Name               string
	Scenario           string
	StartedAt          time.Time
	samples            atomic.Uint64
	mu                 sync.Mutex
	terminated         map[string]struct{}
	managed            []simulatedIdentity
}

func NewSimulated(name, scenario string) *Simulated {
	return &Simulated{Name: name, Scenario: scenario, StartedAt: time.Now(), terminated: make(map[string]struct{})}
}

type simulatedIdentity struct {
	username string
	uid      uint32
	enabled  bool
}

func (s *Simulated) SetManagedUsers(users []protocol.DesiredUser) {
	s.SetDesiredUsers("", users)
}
func (s *Simulated) SetDesiredUsers(workstationID string, users []protocol.DesiredUser) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.initAccounts()
	s.managed = nil
	for _, entry := range users {
		s.managed = append(s.managed, simulatedIdentity{entry.Username, uint32(entry.UID), entry.Enabled})
		if _, exists := s.localAccounts[entry.Username]; !exists && entry.Enabled {
			s.accountIncarnation++
			s.localAccounts[entry.Username] = reconcile.LocalAccount{Username: entry.Username, UID: entry.UID, GID: entry.GID, Home: "/home/" + entry.Username, PrimaryGroup: entry.Username, Fingerprint: fmt.Sprintf("%x", sha256.Sum256([]byte(fmt.Sprintf("%s:%s:%d", s.Name, entry.Username, s.accountIncarnation)))), Eligible: true, Exists: true, OwnerWorkstationID: workstationID}
		}
	}
	sort.Slice(s.managed, func(i, j int) bool { return s.managed[i].username < s.managed[j].username })
}

func (s *Simulated) Collect(_ context.Context, version string) (protocol.Heartbeat, error) {
	if s.Scenario == "offline" {
		return protocol.Heartbeat{}, ErrReportingPaused
	}
	cpu, disk := 24.5, 37.0
	sessions := []protocol.Session{{Username: "researcher", Terminal: "pts/0", RemoteHost: "10.20.0.15"}}
	if s.Scenario == "high-cpu" {
		cpu = 94.2
	}
	if s.Scenario == "high-disk" {
		disk = 96.1
	}
	if s.Scenario == "multi-user" {
		sessions = append(sessions, protocol.Session{Username: "analyst", Terminal: "pts/1", RemoteHost: "10.20.0.16"}, protocol.Session{Username: "operator", Terminal: "tty1"})
	}
	s.mu.Lock()
	managed := append([]simulatedIdentity(nil), s.managed...)
	s.mu.Unlock()
	storageUsers := []protocol.UserStorage{}
	if len(managed) > 0 {
		sessions = []protocol.Session{}
		for _, identity := range managed {
			bytes := uint64(5+identity.uid%4) * 1024 * 1024 * 1024
			storageUsers = append(storageUsers, protocol.UserStorage{Username: identity.username, UID: identity.uid, ObservedAt: time.Now().UTC(), Bytes: &bytes, Status: "measured"})
			if identity.enabled {
				uid := identity.uid
				sessions = append(sessions, protocol.Session{Username: identity.username, UID: &uid, Terminal: "pts/0", RemoteHost: "10.20.0.15"})
			}
		}
	}
	memoryTotal := uint64(64 * 1024 * 1024 * 1024)
	storageTotal := uint64(2 * 1024 * 1024 * 1024 * 1024)
	gpus, gpuProcesses := s.gpuInventory()
	return protocol.Heartbeat{
		ObservedAt: time.Now().UTC(), NodeVersion: version, Hostname: s.Name, IPAddresses: ipAddresses(), UserStorage: storageUsers, BootID: "simulation-" + s.Name,
		UptimeSeconds: uint64(time.Since(s.StartedAt).Seconds()) + 3600,
		Inventory: protocol.Inventory{
			OperatingSystem: "Simulated Linux 1.0",
			CPU:             protocol.CPU{LogicalCores: 24, Model: "Simulated Workstation CPU", UtilizationPercent: cpu},
			Memory:          protocol.Memory{TotalBytes: memoryTotal, UsedBytes: memoryTotal * 43 / 100, UtilizationPercent: 43},
			Storage:         protocol.Storage{Path: "/", TotalBytes: storageTotal, UsedBytes: uint64(float64(storageTotal) * disk / 100), UtilizationPercent: disk},
			Sessions:        sessions,
			GPUStatus:       "available",
			GPUs:            gpus,
			GPUProcesses:    gpuProcesses,
		},
	}, nil
}

func (s *Simulated) gpuInventory() ([]protocol.GPU, []protocol.GPUProcess) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sample := s.samples.Add(1)
	temperature0, temperature1 := 41.0, 39.0
	gpus := []protocol.GPU{
		{UUID: "GPU-" + s.Name + "-0000", Index: 0, Model: "NVIDIA RTX PRO 6000 Blackwell", MemoryTotalBytes: 96_000_000_000, TemperatureC: &temperature0},
		{UUID: "GPU-" + s.Name + "-0001", Index: 1, Model: "NVIDIA RTX PRO 6000 Blackwell", MemoryTotalBytes: 96_000_000_000, TemperatureC: &temperature1},
	}
	processes := []protocol.GPUProcess{}
	busy := s.Scenario == "busy-gpus" || s.Scenario == "multi-process" || s.Scenario == "multi-user" || s.Scenario == "owner-use" || s.Scenario == "reservation-conflict" || s.Scenario == "mixed-owner" || s.Scenario == "unknown-owner" || (s.Scenario == "normal" && sample%2 == 0)
	if !busy || s.Scenario == "free-gpus" {
		return gpus, processes
	}
	gpus[0].UtilizationPercent = 72 + float64(sample%12)
	gpus[0].MemoryUsedBytes = 38_000_000_000
	temperature0 = 67
	gpus[0].TemperatureC = &temperature0
	processes = append(processes, protocol.GPUProcess{GPUUUID: gpus[0].UUID, PID: 4102, UID: 1001, Username: "researcher", Command: "python", MemoryUsedBytes: 38_000_000_000, ProcessStartTicks: 812345})
	if s.Scenario == "owner-use" || s.Scenario == "reservation-conflict" || s.Scenario == "mixed-owner" || s.Scenario == "unknown-owner" {
		username, uid := "alice", uint32(1001)
		if s.Scenario == "reservation-conflict" {
			username, uid = "bob", 1002
		}
		if s.Scenario == "unknown-owner" {
			username, uid = "unknown", 65534
		}
		processes = []protocol.GPUProcess{{GPUUUID: gpus[0].UUID, PID: 6101, UID: uid, Username: username, Command: "python", MemoryUsedBytes: 30_000_000_000, ProcessStartTicks: 1_012_345}}
		if s.Scenario == "mixed-owner" {
			processes = append(processes, protocol.GPUProcess{GPUUUID: gpus[0].UUID, PID: 6102, UID: 1002, Username: "bob", Command: "trainer", MemoryUsedBytes: 8_000_000_000, ProcessStartTicks: 1_012_400})
		}
	}
	if s.Scenario == "multi-process" || s.Scenario == "multi-user" {
		gpus[1].UtilizationPercent = 54 + float64(sample%10)
		gpus[1].MemoryUsedBytes = 24_000_000_000
		temperature1 = 61
		gpus[1].TemperatureC = &temperature1
		processes = append(processes,
			protocol.GPUProcess{GPUUUID: gpus[1].UUID, PID: 5210, UID: 1002, Username: "analyst", Command: "python", MemoryUsedBytes: 18_000_000_000, ProcessStartTicks: 923456},
			protocol.GPUProcess{GPUUUID: gpus[1].UUID, PID: 5277, UID: 1002, Username: "analyst", Command: "llama-server", MemoryUsedBytes: 6_000_000_000, ProcessStartTicks: 923999},
		)
	}
	activeUsers := []simulatedIdentity{}
	for _, identity := range s.managed {
		if identity.enabled {
			activeUsers = append(activeUsers, identity)
		}
	}
	if len(s.managed) > 0 {
		explicitOwners := s.Scenario == "owner-use" || s.Scenario == "reservation-conflict" || s.Scenario == "mixed-owner" || s.Scenario == "unknown-owner"
		if !explicitOwners && len(activeUsers) == 0 {
			processes = nil
		}
		for index := range processes {
			matched := false
			for _, identity := range activeUsers {
				if processes[index].Username == identity.username {
					processes[index].UID = identity.uid
					matched = true
					break
				}
			}
			if !matched && !explicitOwners && len(activeUsers) > 0 {
				identity := activeUsers[index%len(activeUsers)]
				processes[index].Username, processes[index].UID = identity.username, identity.uid
			}
		}
	}
	remaining := processes[:0]
	for _, process := range processes {
		if _, removed := s.terminated[simulatedProcessKey(process.PID, process.UID, process.ProcessStartTicks)]; !removed {
			remaining = append(remaining, process)
		}
	}
	return gpus, remaining
}

func (s *Simulated) Execute(_ context.Context, instruction protocol.TerminationInstruction) protocol.TerminationResult {
	result := protocol.TerminationResult{InstructionID: instruction.InstructionID}
	if instruction.Workstation.Name != s.Name || !time.Now().Before(instruction.ExpiresAt) {
		result.Outcome = "refused_identity"
		result.Detail = "The simulated instruction is expired or belongs to another workstation."
		return result
	}
	_, processes := s.gpuInventory()
	for _, process := range processes {
		if process.PID != instruction.PID {
			continue
		}
		if process.GPUUUID != instruction.GPUUUID {
			result.Outcome = "refused_gpu"
			result.Detail = "The simulated PID is not using the instructed GPU."
			return result
		}
		if process.UID != instruction.UID || process.ProcessStartTicks != instruction.ProcessStartTicks {
			result.Outcome = "refused_identity"
			result.Detail = "The simulated process UID or start identity changed."
			return result
		}
		s.mu.Lock()
		s.terminated[simulatedProcessKey(process.PID, process.UID, process.ProcessStartTicks)] = struct{}{}
		s.mu.Unlock()
		result.Outcome = "terminated"
		result.Detail = "The simulated process exited after SIGTERM."
		result.TermSent = true
		return result
	}
	result.Outcome = "already_exited"
	result.Detail = "The simulated target process had already exited."
	return result
}

func simulatedProcessKey(pid int, uid uint32, startTicks uint64) string {
	return fmt.Sprintf("%d:%d:%d", pid, uid, startTicks)
}

func (s *Simulated) DiscoverAccounts() reconcile.AccountSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.initAccounts()
	accounts := []reconcile.LocalAccount{}
	for _, a := range s.localAccounts {
		accounts = append(accounts, a)
	}
	return reconcile.AccountSnapshot{ObservedAt: time.Now().UTC(), Complete: true, Accounts: accounts}
}
func (s *Simulated) ExecuteAccount(_ context.Context, i reconcile.AccountInstruction) reconcile.AccountResult {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.accountResults == nil {
		s.accountResults = map[string]reconcile.AccountResult{}
	}
	if previous, ok := s.accountResults[i.ID]; ok {
		return previous
	}
	result := reconcile.AccountResult{ID: i.ID, Status: "blocked", Detail: "Simulated identity changed"}
	if a, ok := s.localAccounts[i.Account.Username]; ok && a.Fingerprint == i.Account.Fingerprint && i.WorkstationName == s.Name && time.Now().Before(i.ExpiresAt) {
		if i.Kind == "adopt" {
			a.OwnerWorkstationID = i.WorkstationID
			s.localAccounts[a.Username] = a
			result.Status = "completed"
			result.Detail = "Simulated ownership transferred"
		} else if i.Kind == "remove" && a.OwnerWorkstationID == i.WorkstationID {
			if s.Scenario == "account-busy" {
				result.Detail = "Account has running processes; explicit retry required"
				s.accountResults[i.ID] = result
				return result
			}
			delete(s.localAccounts, a.Username)
			result.Status = "completed"
			result.Detail = "Simulated account removed"
		}
	}
	s.accountResults[i.ID] = result
	return result
}

func (s *Simulated) initAccounts() {
	if s.localAccounts == nil {
		s.localAccounts = map[string]reconcile.LocalAccount{}
		for i, name := range []string{"migrant", "migration-test"} {
			uid := 20500 + i
			s.localAccounts[name] = reconcile.LocalAccount{Username: name, UID: uid, GID: uid, Home: "/home/" + name, PrimaryGroup: name, Fingerprint: fmt.Sprintf("%x", sha256.Sum256([]byte(s.Name+name))), Eligible: true, Exists: true}
		}
	}
}
