import type { QueryClient } from '@tanstack/react-query';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { hasSession, loadTokens } from '@/api/client';
import { confirmChatDelivered } from '@/hooks/dietitian';

// What happens when the push for a new chat message reaches this phone.
//
// The server cannot hold a line open to the app, so it sends a push with each message. The
// push does three jobs here:
//   1. it tells the server the message has arrived, which is what turns the sender's single
//      tick into two, even when this app is in the background or closed;
//   2. with the app open, it has the conversation fetched at once, so the message shows
//      without waiting for the next timed check;
//   3. tapped, it opens the conversation.
//
// None of this exists on the web or in Expo Go, which cannot receive pushes; there the timed
// check in hooks/dietitian.ts does the work.

const TASK = 'af-chat-push';
const canPush = Platform.OS !== 'web' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

function notifications(): typeof NotificationsModule | null {
  if (!canPush) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-notifications');
  } catch {
    return null;
  }
}

type PushData = { type?: unknown; fromUserId?: unknown } | null | undefined;
const isChat = (data: PushData): data is { type: 'chat'; fromUserId?: string } => data?.type === 'chat';

/** Tells the server this phone has the messages. Quietly: a push that cannot be confirmed is confirmed when the app next opens. */
async function confirm(): Promise<void> {
  try {
    if (!hasSession() && !(await loadTokens())) return;
    await confirmChatDelivered();
  } catch {
    // No network just now, or signed out since.
  }
}

/**
 * Sets up the work done while the app is not on screen. Called once as the app starts,
 * outside any component, so the phone can run it for a push that arrives in the background.
 */
export function initChatPush(): void {
  const N = notifications();
  if (!N) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const TaskManager: typeof import('expo-task-manager') = require('expo-task-manager');
    if (!TaskManager.isTaskDefined(TASK)) {
      TaskManager.defineTask<{ notification?: { data?: PushData }; data?: PushData }>(TASK, async ({ data }) => {
        // The push's own data sits in different places on Android and iOS.
        const payload = data?.notification?.data ?? data?.data ?? (data as PushData);
        if (isChat(payload)) await confirm();
      });
    }
    N.registerTaskAsync(TASK).catch(() => {});
  } catch {
    // Background work is not available on this build; the app confirms when it is next opened.
  }
}

/**
 * Listens while the app is open: a chat push confirms delivery, refreshes every chat
 * answer on screen, and opens the conversation when tapped. Returns the function that stops listening.
 */
export function onChatPush(queryClient: QueryClient, open: (userId: string) => void): () => void {
  const N = notifications();
  if (!N) return () => {};
  const received = N.addNotificationReceivedListener(n => {
    if (!isChat(n.request.content.data as PushData)) return;
    confirm().catch(() => {});
    queryClient.invalidateQueries({ queryKey: ['chat'] });
  });
  const tapped = N.addNotificationResponseReceivedListener(r => {
    const data = r.notification.request.content.data as PushData;
    if (isChat(data) && typeof data.fromUserId === 'string') open(data.fromUserId);
  });
  return () => {
    received.remove();
    tapped.remove();
  };
}
