export const MAX_CHAT_MESSAGE_LENGTH = 1_000;
export const MAX_CHAT_HISTORY_TURNS = 8;

export type ChatRole = "user" | "assistant";
export type ChatTurn = { role: ChatRole; content: string };
