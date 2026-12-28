/**
 * NotificationService - handles sound and desktop (OS) notifications
 */
import { noticeCoveredByRead, type ReadNoticeCutoff } from './readNotice';

let audioCtx: AudioContext | null = null;

/** Play a pleasant two-tone notification beep using Web Audio API (no external file needed) */
export function playNotificationSound(volume = 0.5) {
  try {
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    // Resume if suspended (browser autoplay policy)
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const ctx = audioCtx;
    const vol = Math.max(0, Math.min(1, volume));

    // Two-tone ding: 880 Hz then 1100 Hz
    const tones = [880, 1100];
    let t = ctx.currentTime + 0.01;
    for (const freq of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol * 0.4, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.start(t);
      osc.stop(t + 0.18);
      t += 0.16;
    }
  } catch (e) {
    console.warn('[NotificationService] playSound error:', e);
  }
}

/** Request OS notification permission (call once at app start) */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

// ─── Notification queue ───────────────────────────────────────────────────────
// OS giới hạn số notification hiển thị cùng lúc.
// Queue đảm bảo mỗi notification được hiển thị đủ thời gian trước khi cái tiếp theo.

interface QueueItem {
  title: string;
  body: string;
  icon?: string;
  threadInfo?: { zaloId: string; threadId: string; threadType: number; messageId?: string; messageTimestampMs?: number };
}

const notifQueue: QueueItem[] = [];
let notifBusy = false;
// Track last notification time per thread để group rapid messages
const lastNotifTime: Record<string, number> = {};
// Active notification instance per thread (để replace khi có tin mới cùng thread)
const activeNotifs: Record<string, Notification> = {};
const activeNotifInfo: Record<string, QueueItem['threadInfo']> = {};

function processQueue() {
  if (notifBusy || notifQueue.length === 0) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  notifBusy = true;
  const item = notifQueue.shift()!;
  const threadKey = item.threadInfo
    ? `${item.threadInfo.zaloId}_${item.threadInfo.threadId}`
    : 'global';

  // Đóng notification cũ của cùng thread nếu còn đang hiện
  if (activeNotifs[threadKey]) {
    try { activeNotifs[threadKey].close(); } catch {}
    delete activeNotifs[threadKey];
  }

  try {
    const n = new Notification(item.title, {
      body: item.body.length > 120 ? item.body.slice(0, 117) + '…' : item.body,
      icon: item.icon || undefined,
      silent: true,
      // KHÔNG dùng tag - tag khiến OS replace thay vì stack, làm mất notification
    });

    activeNotifs[threadKey] = n;
    activeNotifInfo[threadKey] = item.threadInfo;

    // Lưu ref để onclick có thể truy cập ngay cả sau khi timeout close
    const threadInfo = item.threadInfo;
    let handled = false;

    if (threadInfo) {
      n.onclick = () => {
        if (handled) return;
        handled = true;
        try { n.close(); } catch {}
        // n.onclose releases the queue slot; deleting here would leave notifBusy stuck.
        // Gửi IPC mở hội thoại
        try {
          (window as any).electronAPI?.app?.openThread(threadInfo);
        } catch (e) {
          console.warn('[NotificationService] openThread IPC error:', e);
        }
      };
    }

    // onclose: giải phóng queue slot cho notification tiếp theo
    n.onclose = () => {
      if (activeNotifs[threadKey] === n) {
        delete activeNotifs[threadKey];
        delete activeNotifInfo[threadKey];
        notifBusy = false;
        setTimeout(processQueue, 300);
      }
    };

    // Hiển thị 4 giây, sau đó tự động đóng
    // onclose sẽ xử lý queue tiếp theo (không cần duplicate trong setTimeout)
    setTimeout(() => {
      try { n.close(); } catch {}
    }, 4000);
  } catch (e) {
    console.warn('[NotificationService] showDesktopNotification error:', e);
    notifBusy = false;
    setTimeout(processQueue, 300);
  }
}

/** Show a desktop (OS) notification that appears in the system tray corner.
 *  Sử dụng queue để đảm bảo mọi notification đều được hiển thị.
 *  Rapid messages từ cùng thread trong 800ms được gộp thành 1 notification.
 */
export function showDesktopNotification(
  title: string,
  body: string,
  icon?: string,
  threadInfo?: { zaloId: string; threadId: string; threadType: number; messageId?: string; messageTimestampMs?: number }
) {
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const threadKey = threadInfo
    ? `${threadInfo.zaloId}_${threadInfo.threadId}`
    : 'global';

  const now = Date.now();
  const timeSinceLast = now - (lastNotifTime[threadKey] || 0);
  lastNotifTime[threadKey] = now;

  // Nếu có notification cùng thread đang trong queue, replace nó thay vì add mới
  if (timeSinceLast < 800) {
    const existingIdx = notifQueue.findIndex(
      q => q.threadInfo?.threadId === threadInfo?.threadId &&
           q.threadInfo?.zaloId === threadInfo?.zaloId
    );
    if (existingIdx >= 0) {
      const queued = notifQueue[existingIdx];
      const queuedTime = Number(queued.threadInfo?.messageTimestampMs || 0);
      const incomingTime = Number(threadInfo?.messageTimestampMs || 0);
      // A delayed older event must not replace the newest queued message.
      if (queuedTime > 0 && incomingTime > 0 && incomingTime < queuedTime) return;
      // Keep body and read marker from the SAME message. Otherwise a read
      // receipt for the old message can dismiss a newer unread notification.
      queued.body = body;
      queued.title = title;
      queued.icon = icon;
      queued.threadInfo = threadInfo;
      return;
    }
  }

  notifQueue.push({ title, body, icon, threadInfo });
  processQueue();
}

/** Cancel only verified-read Facebook/Telegram messages, not later arrivals or unrelated threads. */
export function dismissReadNotifications(accountId: string, threadId: string, cutoff: ReadNoticeCutoff): void {
  const isCovered = (info: QueueItem['threadInfo']) => !!info
    && info.zaloId === accountId && info.threadId === threadId
    && noticeCoveredByRead({ msgId: info.messageId, timestamp: info.messageTimestampMs }, cutoff);
  for (let i = notifQueue.length - 1; i >= 0; i--) {
    if (isCovered(notifQueue[i].threadInfo)) notifQueue.splice(i, 1);
  }
  const key = `${accountId}_${threadId}`;
  if (activeNotifs[key] && isCovered(activeNotifInfo[key])) {
    try { activeNotifs[key].close(); } catch {}
  }
}
