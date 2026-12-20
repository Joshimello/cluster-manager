package inventory

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/Joshimello/cluster-manager/node/internal/reconcile"
)

func TestHomeStorageOnlyReportsOwnedIdentities(t *testing.T) {
	path := filepath.Join(t.TempDir(), "managed.json")
	state := reconcile.ManagedState{SchemaVersion: 2, WorkstationID: "workstation-id", WorkstationName: "ws01", Users: map[string]reconcile.ManagedUser{
		"missing-metrics-user": {Username: "missing-metrics-user", WorkstationID: "workstation-id", WorkstationName: "ws01", UID: 20001, GID: 20001, HomeDirectory: "/", PrimaryGroup: "missing-metrics-user", CreationPhase: "active"},
		"unowned":              {Username: "unowned", WorkstationID: "another-id", WorkstationName: "ws01", UID: 20002, GID: 20002, PrimaryGroup: "unowned", CreationPhase: "active"},
	}}
	data, _ := json.Marshal(state)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	values := newHomeStorageCollector("ws01", path).collect(context.Background())
	if len(values) != 1 || values[0].Bytes != nil || values[0].Status != "identity_mismatch" {
		t.Fatalf("unowned storage was measured: %#v", values)
	}
	if values := newHomeStorageCollector("ws02", path).collect(context.Background()); len(values) != 0 {
		t.Fatalf("another workstation ledger was read: %#v", values)
	}
}

func TestHomeDiskBytesDoesNotFollowSymlinks(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the node uses Linux coreutils du")
	}
	home, outside := t.TempDir(), t.TempDir()
	if err := os.WriteFile(filepath.Join(home, "owned"), make([]byte, 4096), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "other"), make([]byte, 10*1024*1024), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(home, "link")); err != nil {
		t.Fatal(err)
	}
	bytes, err := homeDiskBytes(context.Background(), home)
	if err != nil {
		t.Fatal(err)
	}
	if bytes == 0 || bytes >= 10*1024*1024 {
		t.Fatalf("followed symlink or lost owned blocks: %d", bytes)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := homeDiskBytes(ctx, home); err == nil {
		t.Fatal("cancelled scan succeeded")
	}
}

func fakeDu(t *testing.T, script string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("uses a shell script")
	}
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "du"), []byte("#!/bin/sh\n"+script+"\n"), 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin)
}

func TestHomeDiskBytesKeepsTotalWhenFilesVanishMidScan(t *testing.T) {
	fakeDu(t, `echo "du: cannot access 'x/ckpt.tmp': No such file or directory" >&2; printf '4096\t/home/user\n'; exit 1`)
	bytes, err := homeDiskBytes(context.Background(), "/home/user")
	if err != nil || bytes != 4096 {
		t.Fatalf("partial du total was discarded: %d %v", bytes, err)
	}
}

func TestHomeDiskBytesFailsWithoutTotal(t *testing.T) {
	fakeDu(t, `echo "du: fatal" >&2; exit 1`)
	if _, err := homeDiskBytes(context.Background(), "/home/user"); err == nil {
		t.Fatal("du failure without output succeeded")
	}
}

func TestHomeStorageSnapshotDropsUsersNoLongerManaged(t *testing.T) {
	path := filepath.Join(t.TempDir(), "managed.json")
	write := func(users map[string]reconcile.ManagedUser) {
		data, _ := json.Marshal(reconcile.ManagedState{SchemaVersion: 2, WorkstationID: "workstation-id", WorkstationName: "ws01", Users: users})
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	user := func(name string, uid int) reconcile.ManagedUser {
		return reconcile.ManagedUser{Username: name, WorkstationID: "workstation-id", WorkstationName: "ws01", UID: uid, GID: uid, HomeDirectory: "/", PrimaryGroup: name, CreationPhase: "active"}
	}
	collector := newHomeStorageCollector("ws01", path)
	write(map[string]reconcile.ManagedUser{"a-metrics-user": user("a-metrics-user", 20001), "b-metrics-user": user("b-metrics-user", 20002)})
	collector.collect(context.Background())
	collector.lastFinished = time.Now()
	if values := collector.snapshot(context.Background()); len(values) != 2 || values[0].Username != "a-metrics-user" {
		t.Fatalf("pass results missing from snapshot: %#v", values)
	}
	write(map[string]reconcile.ManagedUser{"b-metrics-user": user("b-metrics-user", 20002)})
	collector.collect(context.Background())
	if values := collector.snapshot(context.Background()); len(values) != 1 || values[0].Username != "b-metrics-user" {
		t.Fatalf("removed user still reported: %#v", values)
	}
}
