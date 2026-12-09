export const ASK_EVENT = "vyris:ask";
export const ASK_STATE_EVENT = "vyris:ask-state";

export interface AskDetail {
  prompt?: string;
  toggle?: boolean;
  close?: boolean;
  botId?: string;
}

export function closeAskVyris(): void {
  openAskVyris({ close: true });
}

export function openAskVyris(detail: AskDetail = {}): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail }));
}
