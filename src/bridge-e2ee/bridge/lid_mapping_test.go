package bridge

import (
	"bytes"
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"go.mau.fi/whatsmeow/store"
	waTypes "go.mau.fi/whatsmeow/types"
)

func mappingPN(user string, device uint16) waTypes.JID {
	return waTypes.JID{User: user, Device: device, Server: waTypes.DefaultUserServer}
}

func mappingLID(user string, device uint16) waTypes.JID {
	return waTypes.JID{User: user, Device: device, Server: waTypes.HiddenUserServer}
}

func TestLIDMappingsPersistAndRetainExistingSignalSessions(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "device.json")
	ds, err := NewDeviceStore(path)
	if err != nil {
		t.Fatal(err)
	}
	pn, lid := mappingPN("15550001", 6), mappingLID("90000001", 6)
	pnAddr, lidAddr := pn.SignalAddress().String(), lid.SignalAddress().String()
	if err := ds.PutSession(ctx, pnAddr, []byte("pn-ratchet")); err != nil {
		t.Fatal(err)
	}
	if err := ds.PutSession(ctx, lidAddr, []byte("lid-ratchet")); err != nil {
		t.Fatal(err)
	}

	if err := ds.PutLIDMapping(ctx, lid, pn); err != nil {
		t.Fatal(err)
	}
	gotLID, err := ds.GetLIDForPN(ctx, pn)
	if err != nil || gotLID != lid {
		t.Fatalf("GetLIDForPN=%v, %v; want %v", gotLID, err, lid)
	}
	gotPN, err := ds.GetPNForLID(ctx, lid)
	if err != nil || gotPN != pn {
		t.Fatalf("GetPNForLID=%v, %v; want %v", gotPN, err, pn)
	}
	pnOtherDevice := mappingPN(pn.User, 11)
	lidOtherDevice, err := ds.GetLIDForPN(ctx, pnOtherDevice)
	if err != nil || lidOtherDevice != mappingLID(lid.User, 11) {
		t.Fatalf("mapped PN device not preserved: %v, %v", lidOtherDevice, err)
	}

	reloaded, err := NewDeviceStore(path)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	gotLID, err = reloaded.GetLIDForPN(ctx, pn)
	if err != nil || gotLID != lid {
		t.Fatalf("reloaded mapping=%v, %v", gotLID, err)
	}
	gotPN, err = reloaded.GetPNForLID(ctx, lid)
	if err != nil || gotPN != pn {
		t.Fatalf("reloaded reverse mapping=%v, %v", gotPN, err)
	}
	for address, want := range map[string]string{pnAddr: "pn-ratchet", lidAddr: "lid-ratchet"} {
		got, err := reloaded.GetSession(ctx, address)
		if err != nil || !bytes.Equal(got, []byte(want)) {
			t.Fatalf("session at %q changed on mapping write/reload", address)
		}
	}
}

func TestLIDMappingsHandleRotationAndBatchAtomically(t *testing.T) {
	ctx := context.Background()
	ds, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	pn1, pn2 := mappingPN("15550001", 0), mappingPN("15550002", 0)
	lid1, lid2 := mappingLID("90000001", 0), mappingLID("90000002", 0)
	if err := ds.PutLIDMapping(ctx, lid1, pn1); err != nil {
		t.Fatal(err)
	}
	if err := ds.PutSession(ctx, pn1.SignalAddress().String(), []byte("original-pn-session")); err != nil {
		t.Fatal(err)
	}

	// Reassignment must discard stale reverse mappings, not delete cryptographic sessions.
	if err := ds.PutLIDMapping(ctx, lid1, pn2); err != nil {
		t.Fatal(err)
	}
	missing, err := ds.GetLIDForPN(ctx, pn1)
	if err != nil || !missing.IsEmpty() {
		t.Fatalf("stale PN remained mapped: %v, %v", missing, err)
	}
	if err := ds.PutLIDMapping(ctx, lid2, pn2); err != nil {
		t.Fatal(err)
	}
	missing, err = ds.GetPNForLID(ctx, lid1)
	if err != nil || !missing.IsEmpty() {
		t.Fatalf("stale LID remained mapped: %v, %v", missing, err)
	}

	invalid := store.LIDMapping{LID: waTypes.JID{User: "90000003", Server: waTypes.MessengerServer}, PN: pn1}
	err = ds.PutManyLIDMappings(ctx, []store.LIDMapping{{LID: lid1, PN: pn1}, invalid})
	if err == nil {
		t.Fatal("invalid mapping batch unexpectedly succeeded")
	}
	missing, _ = ds.GetLIDForPN(ctx, pn1)
	if !missing.IsEmpty() {
		t.Fatal("invalid batch was partially applied")
	}

	if err := ds.PutManyLIDMappings(ctx, []store.LIDMapping{{LID: lid1, PN: pn1}, {LID: lid2, PN: pn1}}); err != nil {
		t.Fatal(err)
	}
	mapped, err := ds.GetLIDForPN(ctx, pn1)
	if err != nil || mapped != lid2 {
		t.Fatalf("last mapping in batch was not applied: %v, %v", mapped, err)
	}
	missing, err = ds.GetPNForLID(ctx, lid1)
	if err != nil || !missing.IsEmpty() {
		t.Fatal("batch left conflicting reverse mapping")
	}

	got, err := ds.GetSession(ctx, pn1.SignalAddress().String())
	if err != nil || !bytes.Equal(got, []byte("original-pn-session")) {
		t.Fatal("mapping rotation mutated Signal session")
	}
}

func TestLIDMappingsBulkLookupAndLegacySnapshot(t *testing.T) {
	ctx := context.Background()
	ds, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	pn := mappingPN("15550001", 5)
	lid := mappingLID("90000001", 5)
	if err := ds.PutLIDMapping(ctx, lid, pn); err != nil {
		t.Fatal(err)
	}
	query := []waTypes.JID{pn, mappingPN(pn.User, 7), mappingPN("not-known", 1), mappingLID("90000001", 5)}
	mapped, err := ds.GetManyLIDsForPNs(ctx, query)
	if err != nil || len(mapped) != 2 || mapped[pn] != lid || mapped[query[1]] != mappingLID(lid.User, 7) {
		t.Fatalf("bulk lookup=%v, %v", mapped, err)
	}
	raw, err := ds.GetDeviceData()
	if err != nil {
		t.Fatal(err)
	}
	restored, err := NewDeviceStoreFromData(raw)
	if err != nil {
		t.Fatal(err)
	}
	found, err := restored.GetLIDForPN(ctx, pn)
	if err != nil || found != lid {
		t.Fatal("encrypted snapshot transport lost PN/LID mapping")
	}

	// Old snapshots without this field must remain readable.
	var legacy map[string]json.RawMessage
	if err := json.Unmarshal([]byte(raw), &legacy); err != nil {
		t.Fatal(err)
	}
	delete(legacy, "pn_to_lid")
	old, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	legacyStore, err := NewDeviceStoreFromData(string(old))
	if err != nil {
		t.Fatal(err)
	}
	missing, err := legacyStore.GetLIDForPN(ctx, pn)
	if err != nil || !missing.IsEmpty() {
		t.Fatal("legacy snapshot unexpectedly contains mapping")
	}

	legacy["pn_to_lid"] = json.RawMessage(`{"100":"999","200":"999"}`)
	corrupted, err := json.Marshal(legacy)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := NewDeviceStoreFromData(string(corrupted)); err == nil {
		t.Fatal("ambiguous PN/LID snapshot accepted")
	}
}

func TestLIDMappingPersistenceFailureRollsBack(t *testing.T) {
	ctx := context.Background()
	ds, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	pn1, lid1 := mappingPN("15550001", 0), mappingLID("90000001", 0)
	if err := ds.PutLIDMapping(ctx, lid1, pn1); err != nil {
		t.Fatal(err)
	}
	// The parent directory is deliberately missing. Atomic persistence must fail.
	ds.path = filepath.Join(t.TempDir(), "missing-dir", "device.json")
	pn2, lid2 := mappingPN("15550002", 0), mappingLID("90000002", 0)
	if err := ds.PutLIDMapping(ctx, lid2, pn2); err == nil {
		t.Fatal("write unexpectedly succeeded")
	}
	got, err := ds.GetLIDForPN(ctx, pn1)
	if err != nil || got != lid1 {
		t.Fatal("earlier mapping disappeared after failed write")
	}
	got, err = ds.GetLIDForPN(ctx, pn2)
	if err != nil || !got.IsEmpty() {
		t.Fatal("failed write leaked mapping into memory")
	}
}
