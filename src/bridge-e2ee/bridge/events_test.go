package bridge

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"go.mau.fi/mautrix-meta/pkg/messagix"
	"go.mau.fi/mautrix-meta/pkg/messagix/table"
	waTypes "go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
)

func newEventPipelineTestClient(t *testing.T, liveCutoffMs int64) *Client {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	return &Client{
		eventChan:           make(chan *Event, 16),
		ctx:                 ctx,
		cancel:              cancel,
		threadCache:         make(map[int64]*Thread),
		recentMessages:      make(map[string]recentMessageEvent),
		liveMessageCutoffMs: liveCutoffMs,
	}
}

func TestHandleSocketErrorsWithoutUnderlyingError(t *testing.T) {
	tests := []struct {
		name  string
		event any
		code  int
	}{
		{name: "socket disconnected", event: &messagix.TransientDisconnectEvent{}},
		{name: "permanent failure", event: &messagix.PermanentErrorEvent{}, code: 1},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			client := newEventPipelineTestClient(t, 0)
			client.regularConnected.Store(true)
			client.handleMessagixEvent(context.Background(), test.event)
			if client.IsConnected() {
				t.Fatal("client remained connected after a socket failure")
			}

			raw := <-client.eventChan
			if raw.Type != EventTypeRaw {
				t.Fatalf("first event type = %q, want %q", raw.Type, EventTypeRaw)
			}
			diagnostic := <-client.eventChan
			if diagnostic.Type != EventTypeError {
				t.Fatalf("diagnostic event type = %q, want %q", diagnostic.Type, EventTypeError)
			}
			errorEvent, ok := diagnostic.Data.(*ErrorEvent)
			if !ok || errorEvent.Message == "" || errorEvent.Code != test.code {
				t.Fatalf("diagnostic event data = %#v, want fallback message and code %d", diagnostic.Data, test.code)
			}
		})
	}
}

func TestHandleE2EEUndecryptableMessageEmitsDiagnostic(t *testing.T) {
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	stamp := time.Now()
	client.handleE2EEEvent(&events.UndecryptableMessage{
		Info: waTypes.MessageInfo{
			MessageSource: waTypes.MessageSource{
				Chat:     waTypes.JID{User: "123"},
				Sender:   waTypes.JID{User: "456"},
				IsFromMe: false,
			},
			ID:        "mid.encrypted.test",
			Timestamp: stamp,
		},
		IsUnavailable: true,
	})

	raw := <-client.eventChan
	if raw.Type != EventTypeRaw {
		t.Fatalf("first event type = %q, want %q", raw.Type, EventTypeRaw)
	}
	diagnostic := <-client.eventChan
	if diagnostic.Type != EventTypeError {
		t.Fatalf("diagnostic event type = %q, want %q", diagnostic.Type, EventTypeError)
	}
	errorEvent, ok := diagnostic.Data.(*ErrorEvent)
	if !ok || errorEvent.Code != 2 {
		t.Fatalf("diagnostic event data = %#v, want decrypt error", diagnostic.Data)
	}
	if errorEvent.MessageID != "mid.encrypted.test" || errorEvent.ThreadID != "123" ||
		errorEvent.TimestampMs != stamp.UnixMilli() || errorEvent.IsFromMe ||
		!errorEvent.IsUnavailable {
		t.Fatalf("diagnostic is missing safe routing metadata: %#v", errorEvent)
	}
	jsonData, err := json.Marshal(errorEvent)
	if err != nil || !strings.Contains(string(jsonData), `"isFromMe":false`) {
		t.Fatalf("incoming=false must be present in JSON for Electron classification")
	}
}

func TestUndecryptableSessionDiagnosticContainsNoSignalSecrets(t *testing.T) {
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	store, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	client.DeviceStore = store
	ctx := context.Background()
	sender := waTypes.JID{User: "456", Device: 1, Server: waTypes.HiddenUserServer}
	address := sender.SignalAddress().String()
	if err := store.PutSession(ctx, address, []byte("secret-ratchet-session")); err != nil {
		t.Fatal(err)
	}
	var publicIdentity [32]byte
	publicIdentity[0] = 12
	if err := store.PutIdentity(ctx, address, publicIdentity); err != nil {
		t.Fatal(err)
	}
	client.handleE2EEEvent(&events.UndecryptableMessage{Info: waTypes.MessageInfo{
		MessageSource: waTypes.MessageSource{Chat: waTypes.JID{User: "123"}, Sender: sender},
		ID:            "mid.fake", Timestamp: time.Now(),
	}})
	<-client.eventChan // raw event
	diagnostic := <-client.eventChan
	payload, ok := diagnostic.Data.(*ErrorEvent)
	if !ok || !payload.SignalSessionChecked || !payload.SignalSessionExists || !payload.SignalIdentityExists {
		t.Fatalf("missing boolean session presence metadata: %#v", diagnostic.Data)
	}
	if len(payload.SignalAddressFingerprint) != 12 {
		t.Fatalf("fingerprint length = %d, want 12", len(payload.SignalAddressFingerprint))
	}
	jsonBytes, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(jsonBytes), address) ||
		strings.Contains(string(jsonBytes), "secret-ratchet-session") {
		t.Fatal("diagnostic leaked Signal device address or session material")
	}
}

func TestUndecryptableSessionDiagnosticUsesActualAltDecryptionAddress(t *testing.T) {
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	store, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	client.DeviceStore = store
	ctx := context.Background()
	pn := waTypes.JID{User: "11111", Device: 7, Server: waTypes.DefaultUserServer}
	lid := waTypes.JID{User: "22222", Device: 7, Server: waTypes.HiddenUserServer}
	altAddress := lid.SignalAddress().String()
	if err := store.PutSession(ctx, altAddress, []byte("existing-lid-session")); err != nil {
		t.Fatal(err)
	}
	var identity [32]byte
	identity[0] = 72
	if err := store.PutIdentity(ctx, altAddress, identity); err != nil {
		t.Fatal(err)
	}
	client.handleE2EEEvent(&events.UndecryptableMessage{Info: waTypes.MessageInfo{
		MessageSource: waTypes.MessageSource{
			Chat:   waTypes.JID{User: "33333", Server: waTypes.DefaultUserServer},
			Sender: pn, SenderAlt: lid,
		},
		ID: "mid.alt-test", Timestamp: time.Now(),
	}})
	<-client.eventChan
	diagnostic := <-client.eventChan
	payload, ok := diagnostic.Data.(*ErrorEvent)
	if !ok || !payload.SignalSessionChecked || !payload.SignalSessionExists ||
		!payload.SignalIdentityExists || !payload.SignalAddressUsedAlt {
		t.Fatalf("diagnostic must inspect LID decryption session, got %#v", diagnostic.Data)
	}
	pnDigest := sha256.Sum256([]byte(pn.SignalAddress().String()))
	lidDigest := sha256.Sum256([]byte(altAddress))
	if payload.SignalAddressFingerprint != fmt.Sprintf("%x", lidDigest[:6]) ||
		payload.SignalAddressFingerprint == fmt.Sprintf("%x", pnDigest[:6]) {
		t.Fatal("diagnostic must fingerprint the LID actually used for decryption")
	}
	serialized, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(serialized), altAddress) ||
		strings.Contains(string(serialized), "existing-lid-session") {
		t.Fatal("sensitive Signal details must not appear in diagnostic event")
	}
}

func TestUndecryptableDiagnosticDescribesPNLIDRoutingWithoutIdentifiers(t *testing.T) {
	ctx := context.Background()
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	store, err := NewDeviceStoreMemoryOnly()
	if err != nil {
		t.Fatal(err)
	}
	client.DeviceStore = store
	pn := waTypes.JID{User: "155500001", Device: 9, Server: waTypes.DefaultUserServer}
	lid := waTypes.JID{User: "999900001", Device: 9, Server: waTypes.HiddenUserServer}
	if err := store.PutLIDMapping(ctx, lid, pn); err != nil {
		t.Fatal(err)
	}
	client.handleE2EEEvent(&events.UndecryptableMessage{Info: waTypes.MessageInfo{
		MessageSource: waTypes.MessageSource{Chat: waTypes.JID{User: "77777", Server: waTypes.DefaultUserServer}, Sender: pn},
		ID:            "mid.trace", Timestamp: time.Now(),
	}, CiphertextType: "pkmsg"})
	<-client.eventChan
	got := <-client.eventChan
	payload, ok := got.Data.(*ErrorEvent)
	if !ok || payload.SignalSenderKind != "pn" || payload.SignalDecryptionKind != "pn" ||
		!payload.SignalLIDMappingKnown || payload.SignalAddressUsedAlt {
		t.Fatalf("PN without an explicit SenderAlt must be diagnosed without guessing: %#v", got.Data)
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), pn.User) || strings.Contains(string(encoded), lid.User) {
		t.Fatal("routing diagnostic exposed raw PN/LID user")
	}

	// Not every Messenger sender is PN. A missing PN/LID map cannot be
	// blamed for messages with a native Messenger sender JID.
	client.handleE2EEEvent(&events.UndecryptableMessage{Info: waTypes.MessageInfo{
		MessageSource: waTypes.MessageSource{Chat: pn, Sender: waTypes.JID{User: "12345", Server: waTypes.MessengerServer}},
		ID:            "mid.msgr", Timestamp: time.Now(),
	}})
	<-client.eventChan
	got = <-client.eventChan
	payload, ok = got.Data.(*ErrorEvent)
	if !ok || payload.SignalSenderKind != "messenger" || payload.SignalDecryptionKind != "messenger" ||
		payload.SignalLIDMappingKnown {
		t.Fatalf("native Messenger routing classification incorrect: %#v", got.Data)
	}
}

func TestHandleTableEmitsRecentStandaloneUpsert(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{{
		MessageId:   "mid.live",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "/ping",
		TimestampMs: now,
	}}})

	select {
	case event := <-client.eventChan:
		if event.Type != EventTypeMessage {
			t.Fatalf("event type = %q, want %q", event.Type, EventTypeMessage)
		}
		message, ok := event.Data.(*Message)
		if !ok || message.ID != "mid.live" || message.Text != "/ping" {
			t.Fatalf("event data = %#v, want converted live message", event.Data)
		}
	default:
		t.Fatal("recent standalone upsert did not emit a message event")
	}
}

func TestHandleTableDoesNotEmitRangeBackedOrStaleUpserts(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{
		LSInsertNewMessageRange: []*table.LSInsertNewMessageRange{{ThreadKey: 100}},
		LSUpsertMessage: []*table.LSUpsertMessage{
			{
				MessageId:   "mid.backfill",
				ThreadKey:   100,
				SenderId:    200,
				Text:        "/old-command",
				TimestampMs: now - 10_000,
			},
			{
				MessageId:   "mid.stale",
				ThreadKey:   101,
				SenderId:    200,
				Text:        "/old-command",
				TimestampMs: now - 2_000,
			},
		},
	})

	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d message events for backfill/stale upserts, want 0", got)
	}
}

// A live Messenger delta sometimes contains both an upsert and a message
// range. It must not be discarded merely because it is range-backed.
func TestHandleTableEmitsRecentRangeBackedUpsertExactlyOnce(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	payload := &table.LSTable{
		LSInsertNewMessageRange: []*table.LSInsertNewMessageRange{{ThreadKey: 100}},
		LSUpsertMessage: []*table.LSUpsertMessage{{
			MessageId: "mid.range-live", ThreadKey: 100, SenderId: 200,
			Text: "live customer message", TimestampMs: now,
		}},
	}
	client.handleTable(payload)
	client.handleTable(payload)
	if got := len(client.eventChan); got != 1 {
		t.Fatalf("emitted %d events for one range-backed live message, want 1", got)
	}
	msg := (<-client.eventChan).Data.(*Message)
	if msg.ID != "mid.range-live" || msg.Text != "live customer message" {
		t.Fatalf("wrong live message: %#v", msg)
	}
}

func TestHandleTableKeepsRequestedHistoryOutOfLiveEvents(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.historyCollectors = map[int64]*historyCollector{100: newHistoryCollector()}
	client.handleTable(&table.LSTable{
		LSInsertNewMessageRange: []*table.LSInsertNewMessageRange{{ThreadKey: 100}},
		LSUpsertMessage: []*table.LSUpsertMessage{{
			MessageId: "mid.history-new", ThreadKey: 100, SenderId: 200,
			Text: "/do-not-replay", TimestampMs: now,
		}},
	})
	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d events for explicitly requested history, want 0", got)
	}
}

func TestE2EEReadReceiptPropagatesOwnDeviceFlag(t *testing.T) {
	client := newEventPipelineTestClient(t, 0)
	client.handleE2EEEvent(&events.Receipt{
		MessageSource: waTypes.MessageSource{
			Chat:     waTypes.JID{User: "100", Server: waTypes.MessengerServer},
			IsFromMe: true,
		},
		Type:       waTypes.ReceiptTypeRead,
		MessageIDs: []string{"900"},
	})
	if len(client.eventChan) != 2 {
		t.Fatalf("receipt produced %d events, want raw + receipt", len(client.eventChan))
	}
	<-client.eventChan // raw
	out := <-client.eventChan
	if out.Type != EventTypeE2EEReceipt {
		t.Fatalf("unexpected event type: %s", out.Type)
	}
	data, ok := out.Data.(map[string]any)
	if !ok || data["isFromMe"] != true || data["type"] != "read" {
		t.Fatalf("own device flag not forwarded: %#v", data)
	}
}

func TestMessengerOwnReadWatermarkSurvivesThreadSnapshots(t *testing.T) {
	const watermark = int64(1_795_097_000_000)
	tableData := &table.LSTable{
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{{
			ThreadKey: 100, ThreadName: "Test", LastReadWatermarkTimestampMs: watermark,
		}},
	}
	client := newEventPipelineTestClient(t, 0)
	initial := client.collectInitialData(tableData)
	if len(initial.Threads) != 1 || initial.Threads[0].LastReadWatermarkTimestampMs != watermark {
		t.Fatalf("missing initial read watermark: %#v", initial.Threads)
	}
	states := readStatesFromTable(tableData)
	if len(states) != 1 || states[0].ThreadID != 100 || states[0].ReadWatermarkTimestampMs != watermark {
		t.Fatalf("missing recovery state: %#v", states)
	}
}

func TestMessengerThreadUpdateEmitsOnlyNewerOwnRead(t *testing.T) {
	client := newEventPipelineTestClient(t, 0)
	client.FBID = 77
	client.cacheThread(&Thread{ID: 100, LastReadWatermarkTimestampMs: 1_795_097_000_000})
	client.handleTable(&table.LSTable{
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{{
			ThreadKey: 100, LastReadWatermarkTimestampMs: 1_795_097_000_100,
		}},
	})
	if len(client.eventChan) != 1 {
		t.Fatalf("read events = %d, want 1", len(client.eventChan))
	}
	event := <-client.eventChan
	receipt, ok := event.Data.(*ReadReceiptEvent)
	if !ok || event.Type != EventTypeReadReceipt || receipt.ReaderID != 77 ||
		receipt.ThreadID != 100 || receipt.ReadWatermarkTimestampMs != 1_795_097_000_100 {
		t.Fatalf("unexpected self-read event: %#v", event)
	}
	// Same watermark must not generate another notification.
	client.handleTable(&table.LSTable{
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{{
			ThreadKey: 100, LastReadWatermarkTimestampMs: 1_795_097_000_100,
		}},
	})
	if len(client.eventChan) != 0 {
		t.Fatal("duplicate self-read event")
	}
}

func TestCollectInitialDataPreservesHistoryWithoutLiveEvent(t *testing.T) {
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	data := client.collectInitialData(&table.LSTable{
		LSDeleteThenInsertThread: []*table.LSDeleteThenInsertThread{{
			ThreadKey:  100,
			ThreadName: "History chat",
		}},
		LSInsertNewMessageRange: []*table.LSInsertNewMessageRange{{ThreadKey: 100}},
		LSUpsertMessage: []*table.LSUpsertMessage{{
			MessageId:   "mid.history",
			ThreadKey:   100,
			SenderId:    200,
			Text:        "old message",
			TimestampMs: timeNowMs() - 10_000,
		}},
	})

	if len(data.Threads) != 1 || data.Threads[0].ID != 100 {
		t.Fatalf("history threads = %#v, want one cached thread", data.Threads)
	}
	if len(data.Messages) != 1 || data.Messages[0].ID != "mid.history" {
		t.Fatalf("history messages = %#v, want the range-backed message", data.Messages)
	}
	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d live events while collecting history, want 0", got)
	}
}

func TestHandleTableRejectsOldUpsertOnLongLivedConnection(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-int64(time.Hour/time.Millisecond))
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{{
		MessageId:   "mid.old-live",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "/old-command",
		TimestampMs: now - int64(10*time.Minute/time.Millisecond),
	}}})

	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d events for old standalone upsert, want 0", got)
	}
}

func TestHandleTableRejectsStandaloneUpsertBeforeRealtimeWindow(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, 0)
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{{
		MessageId:   "mid.before-connect",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "/ping",
		TimestampMs: now,
	}}})

	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d events before realtime window opened, want 0", got)
	}
}

func TestInitialRealtimeWindowDoesNotReplayPreConnectUpsert(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, 0)
	client.openRealtimeMessageWindow(0)
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{{
		MessageId:   "mid.before-start",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "/old-command",
		TimestampMs: now - 1_000,
	}}})

	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d events for pre-connect upsert, want 0", got)
	}
}

func TestHandleTableEmitsEmptyIDInsertOnlyOnce(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{
		ThreadKey:   100,
		SenderId:    200,
		Text:        "no id",
		TimestampMs: now,
	}}})

	if got := len(client.eventChan); got != 1 {
		t.Fatalf("emitted %d events for one empty-ID insert, want 1", got)
	}
}

func TestConvertThumbsUpDoesNotMutateWrappedMessage(t *testing.T) {
	client := newEventPipelineTestClient(t, timeNowMs()-1_000)
	wrapped := &table.WrappedMessage{
		LSInsertMessage: &table.LSInsertMessage{MessageId: "mid.thumb"},
		Stickers: []*table.LSInsertStickerAttachment{{
			TargetId: facebookThumbsUpSmallStickerID,
		}},
	}

	converted := client.convertWrappedMessage(wrapped, nil)

	if converted.Text != "👍" || len(converted.Attachments) != 0 {
		t.Fatalf("converted thumbs-up = %#v, want emoji without sticker", converted)
	}
	if wrapped.Text != "" || len(wrapped.Stickers) != 1 {
		t.Fatalf("converter mutated wrapped input: %#v", wrapped)
	}
}

func TestHandleTableRejectsInvalidStandaloneUpserts(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{
		{ThreadKey: 100, SenderId: 200, TimestampMs: now},
		{MessageId: "mid.no-thread", SenderId: 200, TimestampMs: now},
		{MessageId: "mid.no-sender", ThreadKey: 100, TimestampMs: now},
		{
			MessageId:   "mid.unsent",
			ThreadKey:   100,
			SenderId:    200,
			TimestampMs: now,
			IsUnsent:    true,
		},
	}})

	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d message events for invalid upserts, want 0", got)
	}
}

func TestHandleTableDeduplicatesUpsertAndInsertMessageID(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{
		LSUpsertMessage: []*table.LSUpsertMessage{{
			MessageId:   "mid.same",
			ThreadKey:   100,
			SenderId:    200,
			Text:        "upsert",
			TimestampMs: now,
		}},
		LSInsertMessage: []*table.LSInsertMessage{{
			MessageId:   "mid.same",
			ThreadKey:   100,
			SenderId:    200,
			Text:        "insert",
			TimestampMs: now,
		}},
	})

	if got := len(client.eventChan); got != 1 {
		t.Fatalf("emitted %d events for duplicate message ID, want 1", got)
	}
	event := <-client.eventChan
	message := event.Data.(*Message)
	if message.Text != "insert" {
		t.Fatalf("deduplicated message text = %q, want insert payload", message.Text)
	}

	client.handleTable(&table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{
		MessageId:   "mid.same",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "replayed",
		TimestampMs: now,
	}}})
	if got := len(client.eventChan); got != 0 {
		t.Fatalf("emitted %d events for cross-table duplicate, want 0", got)
	}
}

func TestAuthoritativeInsertSupersedesEarlierStandaloneUpsert(t *testing.T) {
	now := timeNowMs()
	client := newEventPipelineTestClient(t, now-1_000)
	client.handleTable(&table.LSTable{LSUpsertMessage: []*table.LSUpsertMessage{{
		MessageId:   "mid.upgraded",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "Encrypted placeholder",
		TimestampMs: now,
	}}})

	first := <-client.eventChan
	if message := first.Data.(*Message); message.Text != "Encrypted placeholder" {
		t.Fatalf("standalone payload text = %q", message.Text)
	}

	client.handleTable(&table.LSTable{LSInsertMessage: []*table.LSInsertMessage{{
		MessageId:   "mid.upgraded",
		ThreadKey:   100,
		SenderId:    200,
		Text:        "/ping",
		TimestampMs: now,
	}}})

	if got := len(client.eventChan); got != 1 {
		t.Fatalf("authoritative insert emitted %d events, want 1", got)
	}
	upgraded := (<-client.eventChan).Data.(*Message)
	if upgraded.Text != "/ping" {
		t.Fatalf("authoritative payload text = %q, want /ping", upgraded.Text)
	}
}
