"use client";

import { setNonce } from "get-nonce";

/**
 * Dialogs lock page scrolling by injecting a <style> element at runtime. The
 * Content Security Policy only allows style elements that carry this request's
 * nonce, so the nonce is handed to that library before any dialog can open.
 */
let applied = false;

export function StyleNonce({ nonce }: { nonce: string | undefined }) {
  // Only the first nonce counts: the policy belongs to the document that was
  // loaded, and later in-app navigations carry nonces that document never saw.
  if (nonce && !applied) {
    applied = true;
    setNonce(nonce);
  }
  return null;
}
