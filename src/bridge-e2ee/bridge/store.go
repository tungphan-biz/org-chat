package bridge

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"go.mau.fi/whatsmeow/store"
	waTypes "go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/util/keys"
)

// Implement all the store interfaces for DeviceStore

var ErrUnsupportedStoreOperation = errors.New("device store operation is unsupported")

var _ store.AllStores = (*DeviceStore)(nil)
var _ store.DeviceContainer = (*DeviceStore)(nil)

func unsupportedStoreOperation(ctx context.Context, operation string) error {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	return fmt.Errorf("%w: %s", ErrUnsupportedStoreOperation, operation)
}

func cloneBytes(value []byte) []byte {
	return append([]byte(nil), value...)
}

func signalAddressHasPhone(address, phone string) bool {
	return strings.HasPrefix(address, phone+":")
}

func (ds *DeviceStore) PutIdentity(ctx context.Context, address string, key [32]byte) error {
	return ds.mutateAndSave(ctx, func() {
		ds.identities[address] = key
	})
}

func (ds *DeviceStore) DeleteAllIdentities(ctx context.Context, phone string) error {
	return ds.mutateAndSave(ctx, func() {
		for address := range ds.identities {
			if signalAddressHasPhone(address, phone) {
				delete(ds.identities, address)
			}
		}
	})
}

func (ds *DeviceStore) DeleteIdentity(ctx context.Context, address string) error {
	return ds.mutateAndSave(ctx, func() {
		delete(ds.identities, address)
	})
}

func (ds *DeviceStore) IsTrustedIdentity(ctx context.Context, address string, key [32]byte) (bool, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	existing, ok := ds.identities[address]
	if !ok {
		return true, nil
	}
	return existing == key, nil
}

func (ds *DeviceStore) GetSession(ctx context.Context, address string) ([]byte, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	return cloneBytes(ds.sessions[address]), nil
}

func (ds *DeviceStore) HasSession(ctx context.Context, address string) (bool, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	_, ok := ds.sessions[address]
	return ok, nil
}

// SessionPresence returns only boolean existence metadata. It never returns
// session bytes, private keys or identifiers and does not modify Signal state.
func (ds *DeviceStore) SessionPresence(address string) (hasSession, hasIdentity bool) {
	if ds == nil || address == "" {
		return false, false
	}
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	bytes, exists := ds.sessions[address]
	_, hasIdentity = ds.identities[address]
	return exists && len(bytes) > 0, hasIdentity
}

func (ds *DeviceStore) GetManySessions(ctx context.Context, addresses []string) (map[string][]byte, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	result := make(map[string][]byte, len(addresses))
	for _, addr := range addresses {
		// whatsmeow distinguishes a requested device with a nil session from a
		// device omitted from the result. Keep missing addresses so proactive
		// sends trigger pre-key fetch instead of failing with no Signal session.
		result[addr] = cloneBytes(ds.sessions[addr])
	}
	return result, nil
}

func (ds *DeviceStore) PutSession(ctx context.Context, address string, session []byte) error {
	return ds.mutateAndSave(ctx, func() {
		ds.sessions[address] = cloneBytes(session)
	})
}

func (ds *DeviceStore) PutManySessions(ctx context.Context, sessions map[string][]byte) error {
	return ds.mutateAndSave(ctx, func() {
		for addr, sess := range sessions {
			ds.sessions[addr] = cloneBytes(sess)
		}
	})
}

func (ds *DeviceStore) DeleteAllSessions(ctx context.Context, phone string) error {
	return ds.mutateAndSave(ctx, func() {
		for address := range ds.sessions {
			if signalAddressHasPhone(address, phone) {
				delete(ds.sessions, address)
			}
		}
	})
}

func (ds *DeviceStore) DeleteSession(ctx context.Context, address string) error {
	return ds.mutateAndSave(ctx, func() {
		delete(ds.sessions, address)
	})
}

func (ds *DeviceStore) MigratePNToLID(ctx context.Context, pn, lid waTypes.JID) error {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	pnSignal := pn.SignalAddressUser()
	lidSignal := lid.SignalAddressUser()
	if pnSignal == "" || lidSignal == "" {
		return errors.New("cannot migrate empty PN or LID signal address")
	}
	if pnSignal == lidSignal {
		return nil
	}

	return ds.mutateAndSave(ctx, func() {
		// Existing LID identities can outlive their sessions. Importing an
		// unrelated PN ratchet under a different (or unknown) identity creates
		// a broken session and loses the original PN ratchet. Compare against
		// the identities at migration entry, before moving PN identities.
		originalIdentities := make(map[string][32]byte, len(ds.identities))
		for address, identity := range ds.identities {
			originalIdentities[address] = identity
		}
		identityConflicts := func(pnAddress, lidAddress string) bool {
			lidIdentity, hasLIDIdentity := originalIdentities[lidAddress]
			if !hasLIDIdentity {
				return false
			}
			pnIdentity, hasPNIdentity := originalIdentities[pnAddress]
			return !hasPNIdentity || pnIdentity != lidIdentity
		}
		// A PN and a LID may already have DIFFERENT live Signal ratchets.
		// Migrating on every incoming message must not replace an existing
		// LID session/identity with an older PN record: that strands peers
		// using the current LID session (ErrNoValidSessions).
		for address, session := range ds.sessions {
			if signalAddressHasPhone(address, pnSignal) {
				newAddress := lidSignal + strings.TrimPrefix(address, pnSignal)
				if identityConflicts(address, newAddress) {
					// Preserve both identities and the original PN ratchet.
					continue
				}
				if _, exists := ds.sessions[newAddress]; exists {
					// Keep the PN record as well: it may still be needed by
					// another addressing mode or during peer rekey.
					continue
				}
				ds.sessions[newAddress] = session
				delete(ds.sessions, address)
			}
		}
		for address, identity := range ds.identities {
			if signalAddressHasPhone(address, pnSignal) {
				newAddress := lidSignal + strings.TrimPrefix(address, pnSignal)
				if _, exists := ds.identities[newAddress]; exists {
					continue
				}
				if _, retainedPN := ds.sessions[address]; retainedPN {
					// If PN and LID sessions coexist, importing the PN
					// identity for the LID record may break trust checks.
					continue
				}
				ds.identities[newAddress] = identity
				delete(ds.identities, address)
			}
		}
		oldSenderFragment := ":" + pnSignal + ":"
		newSenderFragment := ":" + lidSignal + ":"
		type senderKeyMigration struct {
			oldKey string
			newKey string
			value  []byte
		}
		senderKeyMigrations := make([]senderKeyMigration, 0)
		for storageKey, senderKey := range ds.senderKeys {
			if fragmentIndex := strings.LastIndex(storageKey, oldSenderFragment); fragmentIndex >= 0 &&
				!strings.Contains(storageKey[fragmentIndex+len(oldSenderFragment):], ":") {
				deviceSuffix := storageKey[fragmentIndex+len(oldSenderFragment):]
				if identityConflicts(pnSignal+":"+deviceSuffix, lidSignal+":"+deviceSuffix) {
					// Sender keys belong to the same peer identity as the session.
					continue
				}
				newStorageKey := storageKey[:fragmentIndex] + newSenderFragment + deviceSuffix
				senderKeyMigrations = append(senderKeyMigrations, senderKeyMigration{
					oldKey: storageKey,
					newKey: newStorageKey,
					value:  senderKey,
				})
			}
		}
		for _, migration := range senderKeyMigrations {
			if _, exists := ds.senderKeys[migration.newKey]; exists {
				// Never overwrite an existing LID sender-key ratchet.
				continue
			}
			ds.senderKeys[migration.newKey] = migration.value
			delete(ds.senderKeys, migration.oldKey)
		}
	})
}

func (ds *DeviceStore) GetOrGenPreKeys(ctx context.Context, count uint32) ([]*keys.PreKey, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	if count == 0 {
		return []*keys.PreKey{}, nil
	}
	result := make([]*keys.PreKey, 0, count)
	err := ds.mutateAndSave(ctx, func() {
		unuploadedIDs := make([]uint32, 0, len(ds.preKeys))
		for id := range ds.preKeys {
			if _, uploaded := ds.uploadedKeys[id]; !uploaded {
				unuploadedIDs = append(unuploadedIDs, id)
			}
		}
		sort.Slice(unuploadedIDs, func(i, j int) bool { return unuploadedIDs[i] < unuploadedIDs[j] })
		for _, id := range unuploadedIDs {
			if uint32(len(result)) == count {
				break
			}
			result = append(result, ds.preKeys[id])
		}
		for uint32(len(result)) < count {
			preKey := keys.NewPreKey(ds.nextPreKeyID)
			ds.preKeys[ds.nextPreKeyID] = preKey
			result = append(result, preKey)
			ds.nextPreKeyID++
		}
	})
	return result, err
}

func (ds *DeviceStore) GenOnePreKey(ctx context.Context) (*keys.PreKey, error) {
	var preKey *keys.PreKey
	err := ds.mutateAndSave(ctx, func() {
		preKey = keys.NewPreKey(ds.nextPreKeyID)
		ds.preKeys[ds.nextPreKeyID] = preKey
		ds.uploadedKeys[ds.nextPreKeyID] = struct{}{}
		ds.nextPreKeyID++
	})
	return preKey, err
}

func (ds *DeviceStore) GetPreKey(ctx context.Context, id uint32) (*keys.PreKey, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	return ds.preKeys[id], nil
}

func (ds *DeviceStore) RemovePreKey(ctx context.Context, id uint32) error {
	return ds.mutateAndSave(ctx, func() {
		delete(ds.preKeys, id)
		delete(ds.uploadedKeys, id)
	})
}

func (ds *DeviceStore) MarkPreKeysAsUploaded(ctx context.Context, upToID uint32) error {
	return ds.mutateAndSave(ctx, func() {
		for id := range ds.preKeys {
			if id <= upToID {
				ds.uploadedKeys[id] = struct{}{}
			}
		}
	})
}

func (ds *DeviceStore) UploadedPreKeyCount(ctx context.Context) (int, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
	}
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	return len(ds.uploadedKeys), nil
}

func (ds *DeviceStore) PutSenderKey(ctx context.Context, group, user string, session []byte) error {
	return ds.mutateAndSave(ctx, func() {
		ds.senderKeys[group+":"+user] = cloneBytes(session)
	})
}

func (ds *DeviceStore) GetSenderKey(ctx context.Context, group, user string) ([]byte, error) {
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	return cloneBytes(ds.senderKeys[group+":"+user]), nil
}

func (ds *DeviceStore) PutDevice(ctx context.Context, device *store.Device) error {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return err
		}
	}
	if device != ds.Device {
		return errors.New("cannot persist a device owned by another store")
	}
	return ds.Save()
}

func (ds *DeviceStore) DeleteDevice(ctx context.Context, device *store.Device) error {
	return ds.deletePersistedDevice(ctx, device)
}

// Unsupported implementations for unrelated store interfaces return an
// explicit error instead of pretending that state was persisted.
func (ds *DeviceStore) PutAppStateSyncKey(ctx context.Context, id []byte, key store.AppStateSyncKey) error {
	return unsupportedStoreOperation(ctx, "PutAppStateSyncKey")
}

func (ds *DeviceStore) GetAppStateSyncKey(ctx context.Context, id []byte) (*store.AppStateSyncKey, error) {
	return nil, unsupportedStoreOperation(ctx, "GetAppStateSyncKey")
}

func (ds *DeviceStore) GetLatestAppStateSyncKeyID(ctx context.Context) ([]byte, error) {
	return nil, unsupportedStoreOperation(ctx, "GetLatestAppStateSyncKeyID")
}

func (ds *DeviceStore) GetAllAppStateSyncKeys(ctx context.Context) ([]*store.AppStateSyncKey, error) {
	return nil, unsupportedStoreOperation(ctx, "GetAllAppStateSyncKeys")
}

func (ds *DeviceStore) PutAppStateVersion(ctx context.Context, name string, version uint64, hash [128]byte) error {
	return unsupportedStoreOperation(ctx, "PutAppStateVersion")
}

func (ds *DeviceStore) GetAppStateVersion(ctx context.Context, name string) (uint64, [128]byte, error) {
	return 0, [128]byte{}, unsupportedStoreOperation(ctx, "GetAppStateVersion")
}

func (ds *DeviceStore) DeleteAppStateVersion(ctx context.Context, name string) error {
	return unsupportedStoreOperation(ctx, "DeleteAppStateVersion")
}

func (ds *DeviceStore) PutAppStateMutationMACs(ctx context.Context, name string, version uint64, mutations []store.AppStateMutationMAC) error {
	return unsupportedStoreOperation(ctx, "PutAppStateMutationMACs")
}

func (ds *DeviceStore) DeleteAppStateMutationMACs(ctx context.Context, name string, indexMACs [][]byte) error {
	return unsupportedStoreOperation(ctx, "DeleteAppStateMutationMACs")
}

func (ds *DeviceStore) GetAppStateMutationMAC(ctx context.Context, name string, indexMAC []byte) (valueMAC []byte, err error) {
	return nil, unsupportedStoreOperation(ctx, "GetAppStateMutationMAC")
}

func (ds *DeviceStore) PutPushName(ctx context.Context, user waTypes.JID, pushName string) (bool, string, error) {
	return false, "", unsupportedStoreOperation(ctx, "PutPushName")
}

func (ds *DeviceStore) PutBusinessName(ctx context.Context, user waTypes.JID, businessName string) (bool, string, error) {
	return false, "", unsupportedStoreOperation(ctx, "PutBusinessName")
}

func (ds *DeviceStore) PutContactName(ctx context.Context, user waTypes.JID, firstName, fullName string) error {
	return unsupportedStoreOperation(ctx, "PutContactName")
}

func (ds *DeviceStore) PutAllContactNames(ctx context.Context, contacts []store.ContactEntry) error {
	return unsupportedStoreOperation(ctx, "PutAllContactNames")
}

func (ds *DeviceStore) PutManyRedactedPhones(ctx context.Context, entries []store.RedactedPhoneEntry) error {
	return unsupportedStoreOperation(ctx, "PutManyRedactedPhones")
}

func (ds *DeviceStore) GetContact(ctx context.Context, user waTypes.JID) (waTypes.ContactInfo, error) {
	return waTypes.ContactInfo{}, unsupportedStoreOperation(ctx, "GetContact")
}

func (ds *DeviceStore) GetAllContacts(ctx context.Context) (map[waTypes.JID]waTypes.ContactInfo, error) {
	return nil, unsupportedStoreOperation(ctx, "GetAllContacts")
}

func (ds *DeviceStore) PutMutedUntil(ctx context.Context, chat waTypes.JID, mutedUntil time.Time) error {
	return unsupportedStoreOperation(ctx, "PutMutedUntil")
}

func (ds *DeviceStore) PutPinned(ctx context.Context, chat waTypes.JID, pinned bool) error {
	return unsupportedStoreOperation(ctx, "PutPinned")
}

func (ds *DeviceStore) PutArchived(ctx context.Context, chat waTypes.JID, archived bool) error {
	return unsupportedStoreOperation(ctx, "PutArchived")
}

func (ds *DeviceStore) GetChatSettings(ctx context.Context, chat waTypes.JID) (waTypes.LocalChatSettings, error) {
	return waTypes.LocalChatSettings{}, unsupportedStoreOperation(ctx, "GetChatSettings")
}

func (ds *DeviceStore) PutMessageSecrets(ctx context.Context, inserts []store.MessageSecretInsert) error {
	return unsupportedStoreOperation(ctx, "PutMessageSecrets")
}

func (ds *DeviceStore) PutMessageSecret(ctx context.Context, chat, sender waTypes.JID, id waTypes.MessageID, secret []byte) error {
	return unsupportedStoreOperation(ctx, "PutMessageSecret")
}

func (ds *DeviceStore) GetMessageSecret(ctx context.Context, chat, sender waTypes.JID, id waTypes.MessageID) ([]byte, waTypes.JID, error) {
	return nil, waTypes.JID{}, unsupportedStoreOperation(ctx, "GetMessageSecret")
}

func (ds *DeviceStore) PutPrivacyTokens(ctx context.Context, tokens ...store.PrivacyToken) error {
	return ds.mutateAndSave(ctx, func() {
		if ds.privacyTokens == nil {
			ds.privacyTokens = make(map[string]store.PrivacyToken)
		}
		for _, token := range tokens {
			token.User = token.User.ToNonAD()
			key := token.User.String()
			existing, exists := ds.privacyTokens[key]
			if exists && token.Timestamp.Before(existing.Timestamp) {
				continue
			}
			if token.SenderTimestamp.IsZero() && exists {
				token.SenderTimestamp = existing.SenderTimestamp
			}
			token.Token = cloneBytes(token.Token)
			ds.privacyTokens[key] = token
		}
	})
}

func (ds *DeviceStore) GetPrivacyToken(ctx context.Context, user waTypes.JID) (*store.PrivacyToken, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	token, ok := ds.privacyTokens[user.ToNonAD().String()]
	if !ok {
		return nil, nil
	}
	token.Token = cloneBytes(token.Token)
	return &token, nil
}

func (ds *DeviceStore) DeleteExpiredPrivacyTokens(ctx context.Context, cutoff time.Time) (int64, error) {
	var deleted int64
	err := ds.mutateAndSave(ctx, func() {
		for user, token := range ds.privacyTokens {
			if token.Timestamp.Before(cutoff) {
				delete(ds.privacyTokens, user)
				deleted++
			}
		}
	})
	return deleted, err
}

func (ds *DeviceStore) PutNCTSalt(ctx context.Context, salt []byte) error {
	return ds.mutateAndSave(ctx, func() {
		ds.nctSalt = cloneBytes(salt)
	})
}

func (ds *DeviceStore) GetNCTSalt(ctx context.Context) ([]byte, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	return cloneBytes(ds.nctSalt), nil
}

func (ds *DeviceStore) DeleteNCTSalt(ctx context.Context) error {
	return ds.mutateAndSave(ctx, func() {
		ds.nctSalt = nil
	})
}

// PN/LID aliases are peer routing metadata: modifying these aliases must
// never delete, migrate, or synthesize any Signal identity or ratchet.
// The upstream LID store keeps one-to-one user mappings and preserves the
// requested device when resolving JIDs.
func validPNLIDPair(lid, pn waTypes.JID) bool {
	return lid.Server == waTypes.HiddenUserServer && pn.Server == waTypes.DefaultUserServer &&
		lid.User != "" && pn.User != "" &&
		strings.TrimSpace(lid.User) == lid.User && strings.TrimSpace(pn.User) == pn.User
}

func (ds *DeviceStore) putLIDMappingLocked(lid, pn waTypes.JID) {
	if previousLID := ds.pnToLID[pn.User]; previousLID != "" && previousLID != lid.User {
		delete(ds.lidToPN, previousLID)
	}
	if previousPN := ds.lidToPN[lid.User]; previousPN != "" && previousPN != pn.User {
		delete(ds.pnToLID, previousPN)
	}
	ds.pnToLID[pn.User] = lid.User
	ds.lidToPN[lid.User] = pn.User
}

func (ds *DeviceStore) PutLIDMapping(ctx context.Context, lid, pn waTypes.JID) error {
	if !validPNLIDPair(lid, pn) {
		return errors.New("invalid PN/LID mapping")
	}
	return ds.mutateAndSave(ctx, func() {
		ds.putLIDMappingLocked(lid, pn)
	})
}

func (ds *DeviceStore) PutManyLIDMappings(ctx context.Context, mappings []store.LIDMapping) error {
	// Fail before applying any of a malformed batch, rather than leaving
	// an inconsistent inverse map. Never log peer identifiers.
	for _, mapping := range mappings {
		if !validPNLIDPair(mapping.LID, mapping.PN) {
			return errors.New("invalid PN/LID mapping in batch")
		}
	}
	if len(mappings) == 0 {
		if ctx != nil {
			return ctx.Err()
		}
		return nil
	}
	return ds.mutateAndSave(ctx, func() {
		for _, mapping := range mappings {
			ds.putLIDMappingLocked(mapping.LID, mapping.PN)
		}
	})
}

func (ds *DeviceStore) GetPNForLID(ctx context.Context, lid waTypes.JID) (waTypes.JID, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return waTypes.JID{}, err
		}
	}
	if lid.Server != waTypes.HiddenUserServer {
		return waTypes.JID{}, errors.New("GetPNForLID requires LID")
	}
	ds.mu.RLock()
	pnUser := ds.lidToPN[lid.User]
	ds.mu.RUnlock()
	if pnUser == "" {
		return waTypes.JID{}, nil
	}
	return waTypes.JID{User: pnUser, Device: lid.Device, Server: waTypes.DefaultUserServer}, nil
}

func (ds *DeviceStore) GetLIDForPN(ctx context.Context, pn waTypes.JID) (waTypes.JID, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return waTypes.JID{}, err
		}
	}
	if pn.Server != waTypes.DefaultUserServer {
		return waTypes.JID{}, errors.New("GetLIDForPN requires PN")
	}
	ds.mu.RLock()
	lidUser := ds.pnToLID[pn.User]
	ds.mu.RUnlock()
	if lidUser == "" {
		return waTypes.JID{}, nil
	}
	return waTypes.JID{User: lidUser, Device: pn.Device, Server: waTypes.HiddenUserServer}, nil
}

func (ds *DeviceStore) GetManyLIDsForPNs(ctx context.Context, pns []waTypes.JID) (map[waTypes.JID]waTypes.JID, error) {
	if ctx != nil {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	result := make(map[waTypes.JID]waTypes.JID)
	ds.mu.RLock()
	defer ds.mu.RUnlock()
	for _, pn := range pns {
		if pn.Server != waTypes.DefaultUserServer {
			continue
		}
		if lidUser := ds.pnToLID[pn.User]; lidUser != "" {
			result[pn] = waTypes.JID{User: lidUser, Device: pn.Device, Server: waTypes.HiddenUserServer}
		}
	}
	return result, nil
}

// The event buffer is intentionally stateless. These methods mirror
// whatsmeow's NoopStore semantics: buffering is an optional retry optimization,
// not durable cryptographic/session state.
func (ds *DeviceStore) GetBufferedEvent(ctx context.Context, ciphertextHash [32]byte) (*store.BufferedEvent, error) {
	return nil, nil
}

func (ds *DeviceStore) PutBufferedEvent(ctx context.Context, ciphertextHash [32]byte, plaintext []byte, serverTimestamp time.Time) error {
	return nil
}

func (ds *DeviceStore) DoDecryptionTxn(ctx context.Context, fn func(context.Context) error) error {
	return fn(ctx)
}

func (ds *DeviceStore) ClearBufferedEventPlaintext(ctx context.Context, ciphertextHash [32]byte) error {
	return nil
}

func (ds *DeviceStore) DeleteOldBufferedHashes(ctx context.Context) error {
	return nil
}

// EventBuffer outgoing-event methods (added in newer whatsmeow). We don't
// persist outgoing events — the bridge is stateless w.r.t. retries.

func (ds *DeviceStore) GetOutgoingEvent(ctx context.Context, chatJID, altChatJID waTypes.JID, id waTypes.MessageID) (string, []byte, error) {
	return "", nil, nil
}

func (ds *DeviceStore) AddOutgoingEvent(ctx context.Context, chatJID waTypes.JID, id waTypes.MessageID, format string, plaintext []byte) error {
	return nil
}

func (ds *DeviceStore) DeleteOldOutgoingEvents(ctx context.Context) error {
	return nil
}
