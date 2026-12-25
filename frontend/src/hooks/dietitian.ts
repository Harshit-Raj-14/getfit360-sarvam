import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import type {
  ChatMessage,
  ChatPage,
  ChatThread,
  ClientDay,
  ClientInvite,
  ClientOverview,
  ClientPlan,
  ClientPlanInput,
  ClientSummary,
  DietitianMe,
  LibraryPlan,
  ReferralCode,
  ReferralPreview,
  ReferralRedeemed,
  ReferralSource,
} from '@/api/dietitianTypes';
import type { Goal, GoalInput, GoalProgress, MealPlanInput, OnboardingInput } from '@/api/types';

// One hook per endpoint of the dietitian side and of the chat. Screens never call the API client directly.
// Query names start with "dietitian" or "chat", so a screen can refresh them on focus by that name.

/** Whether this account may use dietitian mode, and who this user's own dietitians are. */
export const useDietitianMe = (enabled = true) =>
  useQuery({ queryKey: ['dietitian', 'me'], queryFn: () => api.get<DietitianMe>('/dietitian/me'), enabled, staleTime: 5 * 60_000 });

/** A client leaves a dietitian: the dietitian can no longer see their diary or write to them. */
export function useLeaveDietitian() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dietitianId: string) => api.delete<DietitianMe>(`/dietitian/mine/${dietitianId}`),
    onSuccess: me => {
      qc.setQueryData(['dietitian', 'me'], me);
      qc.invalidateQueries({ queryKey: ['chat'] });
    },
  });
}

// ── referral codes ──

/** The dietitian's own code and its link, made the first time she asks. */
export const useMyReferralCode = (enabled = true) =>
  useQuery({ queryKey: ['dietitian', 'referral'], queryFn: () => api.get<ReferralCode>('/referrals/mine'), enabled, staleTime: Infinity });

/** A new code for the dietitian; the old one stops working at once. */
export function useRotateReferralCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ReferralCode>('/referrals/mine/rotate', undefined, { noQueue: true }),
    onSuccess: code => qc.setQueryData(['dietitian', 'referral'], code),
  });
}

/** Who a code belongs to, for the client to see before agreeing. Changes nothing. */
export const useReferralLookup = () =>
  useMutation({ mutationFn: (code: string) => api.get<ReferralPreview>(`/referrals/codes/${encodeURIComponent(code.trim())}`, { noQueue: true }) });

/** The client agrees: they become that dietitian's client at once. */
export function useRedeemReferral() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string; source: ReferralSource }) => api.post<ReferralRedeemed>('/referrals/redeem', input, { noQueue: true }),
    onSuccess: ({ me }) => {
      qc.setQueryData(['dietitian', 'me'], me);
      qc.invalidateQueries({ queryKey: ['chat'] });
    },
  });
}

// ── a dietitian's clients ──

export const useClients = () => useQuery({ queryKey: ['dietitian', 'clients'], queryFn: () => api.get<ClientSummary[]>('/dietitian/clients') });

export const useClient = (clientId: string) =>
  useQuery({ queryKey: ['dietitian', 'client', clientId], queryFn: () => api.get<ClientOverview>(`/dietitian/clients/${clientId}`), enabled: !!clientId });

/** A client's day, read live: what they have logged so far, and the day's report. */
export const useClientDay = (clientId: string, date: string) =>
  useQuery({
    queryKey: ['dietitian', 'day', clientId, date],
    queryFn: () => api.get<ClientDay>(`/dietitian/clients/${clientId}/day?date=${date}`),
    enabled: !!clientId,
  });

/** Which days of a stretch the client logged, for marking a calendar. */
export const useClientProgress = (clientId: string, from: string, to: string) =>
  useQuery({
    queryKey: ['dietitian', 'progress', clientId, from, to],
    queryFn: () => api.get<GoalProgress>(`/dietitian/clients/${clientId}/progress?from=${from}&to=${to}`),
    enabled: !!clientId,
  });

export const useClientPlans = (clientId: string) =>
  useQuery({ queryKey: ['dietitian', 'plans', clientId], queryFn: () => api.get<ClientPlan[]>(`/dietitian/clients/${clientId}/plans`), enabled: !!clientId });

/** One of a client's plans with everything in it. */
export const useClientPlan = (clientId: string, planId: string | null) =>
  useQuery({
    queryKey: ['dietitian', 'plan', clientId, planId],
    queryFn: () => api.get<ClientPlan>(`/dietitian/clients/${clientId}/plans/${planId}`),
    enabled: !!clientId && !!planId,
  });

export function useClientActions() {
  const qc = useQueryClient();
  const changed = () => qc.invalidateQueries({ queryKey: ['dietitian'] });
  return {
    /** Sends a code to the person's email. They read it out to the dietitian, which is their agreement. */
    invite: useMutation({
      mutationFn: (input: { email: string }) => api.post<ClientInvite>('/dietitian/clients/invite', input),
    }),
    /** The code checks out: the account is made (or found) and becomes this dietitian's client. */
    verify: useMutation({
      mutationFn: (input: { email: string; code: string }) =>
        api.post<{ client: ClientSummary; created: boolean }>('/dietitian/clients/verify', input),
      onSuccess: changed,
    }),
    /** Answers the first-run questions on the client's behalf, so they land on their home page when they sign in. */
    onboard: useMutation({
      mutationFn: ({ clientId, input }: { clientId: string; input: Omit<OnboardingInput, 'username'> }) =>
        api.post<ClientSummary>(`/dietitian/clients/${clientId}/onboarding`, input),
      onSuccess: changed,
    }),
    remove: useMutation({ mutationFn: (clientId: string) => api.delete<{ id: string }>(`/dietitian/clients/${clientId}`), onSuccess: changed }),
    saveNotes: useMutation({
      mutationFn: ({ clientId, notes }: { clientId: string; notes: string }) => api.put<ClientSummary>(`/dietitian/clients/${clientId}/notes`, { notes }),
      onSuccess: changed,
    }),
    setGoal: useMutation({
      mutationFn: ({ clientId, input }: { clientId: string; input: GoalInput }) => api.put<Goal>(`/dietitian/clients/${clientId}/goal`, input),
      onSuccess: changed,
    }),
  };
}

/** A dietitian working on a client's meal plans. The client sees every change in their own Meal plans at once. */
export function useClientPlanActions(clientId: string) {
  const qc = useQueryClient();
  const changed = () => {
    qc.invalidateQueries({ queryKey: ['dietitian', 'plans', clientId] });
    qc.invalidateQueries({ queryKey: ['dietitian', 'plan', clientId] });
    // Which plan they follow shows on the client's page and in the list of clients.
    qc.invalidateQueries({ queryKey: ['dietitian', 'client', clientId] });
    qc.invalidateQueries({ queryKey: ['dietitian', 'clients'] });
  };
  /** A new plan also lands in the chat with the client, and may have gone into the library. */
  const sent = () => {
    changed();
    qc.invalidateQueries({ queryKey: ['dietitian', 'library'] });
    qc.invalidateQueries({ queryKey: ['chat'] });
  };
  const base = `/dietitian/clients/${clientId}/plans`;
  return {
    /** `activate` also makes it the plan the client follows from today. */
    create: useMutation({ mutationFn: (input: ClientPlanInput) => api.post<ClientPlan>(base, input), onSuccess: sent }),
    update: useMutation({
      mutationFn: ({ planId, input }: { planId: string; input: Partial<MealPlanInput> }) => api.patch<ClientPlan>(`${base}/${planId}`, input),
      onSuccess: changed,
    }),
    remove: useMutation({ mutationFn: (planId: string) => api.delete<{ id: string }>(`${base}/${planId}`), onSuccess: changed }),
    /** "Use this plan": the client follows it from today. */
    activate: useMutation({ mutationFn: (planId: string) => api.post<ClientPlan[]>(`${base}/${planId}/activate`), onSuccess: changed }),
    deactivate: useMutation({ mutationFn: () => api.post<ClientPlan[]>(`${base}/deactivate`), onSuccess: changed }),
  };
}

// ── the dietitian's plan library ──

/** The plans a dietitian keeps to send to clients. */
export const useLibrary = (enabled = true) =>
  useQuery({ queryKey: ['dietitian', 'library'], queryFn: () => api.get<LibraryPlan[]>('/dietitian/plans'), enabled });

/** One library plan. Opens with what the list had of it. */
export function useLibraryPlan(planId: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['dietitian', 'library', planId],
    queryFn: () => api.get<LibraryPlan>(`/dietitian/plans/${planId}`),
    enabled: !!planId,
    initialData: () => qc.getQueryData<LibraryPlan[]>(['dietitian', 'library'])?.find(plan => plan.id === planId),
    initialDataUpdatedAt: () => qc.getQueryState(['dietitian', 'library'])?.dataUpdatedAt,
  });
}

export function useLibraryActions() {
  const qc = useQueryClient();
  const changed = () => qc.invalidateQueries({ queryKey: ['dietitian', 'library'] });
  return {
    create: useMutation({ mutationFn: (input: MealPlanInput) => api.post<LibraryPlan>('/dietitian/plans', input), onSuccess: changed }),
    update: useMutation({
      mutationFn: ({ planId, input }: { planId: string; input: Partial<MealPlanInput> }) => api.patch<LibraryPlan>(`/dietitian/plans/${planId}`, input),
      onSuccess: changed,
    }),
    remove: useMutation({ mutationFn: (planId: string) => api.delete<{ id: string }>(`/dietitian/plans/${planId}`), onSuccess: changed }),
    /** Sends the plan as it is to the chosen clients: each gets a copy of their own, and a card in their chat. */
    send: useMutation({
      mutationFn: ({ planId, ...input }: { planId: string; clientIds: string[]; activate?: boolean; message?: string }) =>
        api.post<{ sent: { clientId: string; planId: string }[] }>(`/dietitian/plans/${planId}/send`, input),
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: ['dietitian'] });
        qc.invalidateQueries({ queryKey: ['chat'] });
      },
    }),
  };
}

// ── chat ──

// A new message is announced by a push notification, and the app fetches it the moment the
// push arrives (lib/chatPush.ts). Asking again on a timer is only the safety net for a push
// that is late or never comes. Expo Go cannot receive pushes at all, so there the timer is
// the only way and runs fast.
const NO_PUSHES = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
/** How often an open conversation asks for new messages and for ticks changing. */
const CHAT_POLL_MS = NO_PUSHES ? 4000 : 25_000;
const THREADS_POLL_MS = NO_PUSHES ? 15_000 : 60_000;

/**
 * Tells the server that everything sent to this user has reached this phone: the sender's
 * single tick becomes two. Called when a chat push arrives, even with the app in the background.
 */
export const confirmChatDelivered = () => api.post<{ delivered: number }>('/chat/delivered');

/** Every conversation this user has, newest first. Asking also tells the server their messages have arrived here. */
export const useChatThreads = (enabled = true) =>
  useQuery({ queryKey: ['chat', 'threads'], queryFn: () => api.get<ChatThread[]>('/chat/threads'), enabled, refetchInterval: THREADS_POLL_MS });

/** Messages not read yet, for a badge. */
export const useChatUnread = (enabled = true) =>
  useQuery({ queryKey: ['chat', 'unread'], queryFn: () => api.get<{ unread: number }>('/chat/unread'), enabled, refetchInterval: THREADS_POLL_MS });

/** The latest messages with one person, kept fresh while the conversation is open. Asking marks theirs as read. */
export const useChat = (userId: string) =>
  useQuery({
    queryKey: ['chat', 'messages', userId],
    queryFn: () => api.get<ChatPage>(`/chat/${userId}/messages?limit=60`),
    enabled: !!userId,
    // Once the server says the two are no longer linked, there is nothing more to ask for.
    refetchInterval: query => (query.state.error instanceof ApiError && [403, 404].includes(query.state.error.status) ? false : CHAT_POLL_MS),
    retry: (count, err) => count < 2 && err instanceof ApiError && err.status === 0,
  });

/** Older messages than the ones on screen: `before` is the createdAt of the oldest one shown. */
export const fetchOlderMessages = (userId: string, before: string) =>
  api.get<ChatPage>(`/chat/${userId}/messages?limit=60&before=${encodeURIComponent(before)}`);

export function useChatActions(userId: string) {
  const qc = useQueryClient();
  const key = ['chat', 'messages', userId];
  /** Puts a message into the open conversation: a new one at the end, a changed one in its place. */
  const put = (message: ChatMessage) =>
    qc.setQueryData<ChatPage>(key, page =>
      page && {
        ...page,
        messages: page.messages.some(m => m.id === message.id) ? page.messages.map(m => (m.id === message.id ? message : m)) : [...page.messages, message],
      },
    );
  return {
    send: useMutation({
      mutationFn: ({ body, replyToId }: { body: string; replyToId?: string | null }) =>
        api.post<ChatMessage>(`/chat/${userId}/messages`, replyToId ? { body, replyToId } : { body }),
      onSuccess: message => {
        put(message);
        qc.invalidateQueries({ queryKey: ['chat', 'threads'] });
      },
    }),
    /** Puts an emoji on a message the other person sent, or takes it off with null. */
    react: useMutation({
      mutationFn: ({ messageId, emoji }: { messageId: string; emoji: string | null }) =>
        // The client drops null fields from what it sends, so "no reaction" travels as an empty string.
        api.put<ChatMessage>(`/chat/messages/${messageId}/reaction`, { emoji: emoji ?? '' }),
      onSuccess: put,
    }),
  };
}
