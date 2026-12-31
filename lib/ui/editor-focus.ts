"use client";
import { useEffect, useRef } from "react";

/** Move focus after an edit renders. A replaced list falls back to its new heading. */
export function useEditorFocus(id: string | null) {
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const previous = useRef(id);
  useEffect(() => {
    if (previous.current === id) return;
    previous.current = id;
    if (id === null && opener.current?.isConnected) opener.current.focus();
    else heading.current?.focus();
  }, [id]);
  function remember(button: HTMLButtonElement, next: string) {
    opener.current = button;
    if (id === next) heading.current?.focus();
  }
  return { heading, remember };
}
