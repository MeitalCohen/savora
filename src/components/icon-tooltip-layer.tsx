"use client";

import { useEffect, useRef, useState } from "react";

/** How long the pointer has to rest on an icon before its explanation appears. */
const SHOW_DELAY_MS = 1500;
const GAP_PX = 8;
const MAX_WIDTH_PX = 260;

type PositionedTooltip = {
  text: string;
  left: number;
  top: number;
  above: boolean;
};

/**
 * One global layer that turns the `title` already present on every icon-only control into a
 * delayed, styled tooltip. Keeping the accessible name as the single source keeps the labels
 * in sync; the native attribute is removed while hovering so the two tooltips never overlap.
 */
export function IconTooltipLayer() {
  const [tooltip, setTooltip] = useState<PositionedTooltip | null>(null);
  const activeRef = useRef<{ element: HTMLElement; originalTitle: string } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const restoreTitle = () => {
      const active = activeRef.current;
      if (active) {
        if (!active.element.hasAttribute("title")) {
          active.element.setAttribute("title", active.originalTitle);
        }
        activeRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      restoreTitle();
      setTooltip(null);
    };

    const hasVisibleLabel = (element: HTMLElement): boolean => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const text = node.textContent?.trim();
        if (text) {
          const parent = node.parentElement;
          if (!parent?.closest('[aria-hidden="true"]')) return true;
        }
        node = walker.nextNode();
      }
      return false;
    };

    const show = (element: HTMLElement, text: string) => {
      const rect = element.getBoundingClientRect();
      const width = Math.min(MAX_WIDTH_PX, text.length * 8 + 24);
      const center = rect.left + rect.width / 2;
      const left = Math.min(
        Math.max(center, width / 2 + GAP_PX),
        window.innerWidth - width / 2 - GAP_PX,
      );
      const above = rect.top > 56;
      setTooltip({
        text,
        left,
        top: above ? rect.top - GAP_PX : rect.bottom + GAP_PX,
        above,
      });
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest<HTMLElement>("a[title], button[title]");
      if (!control || control === activeRef.current?.element) return;

      hide();
      if (hasVisibleLabel(control)) return;
      const text = control.getAttribute("title")?.trim();
      if (!text) return;

      control.removeAttribute("title");
      activeRef.current = { element: control, originalTitle: text };
      timer = setTimeout(() => {
        timer = null;
        show(control, text);
      }, SHOW_DELAY_MS);
    };

    const onPointerOut = (event: PointerEvent) => {
      const active = activeRef.current;
      if (!active) return;
      const related = event.relatedTarget;
      if (related instanceof Node && active.element.contains(related)) return;
      hide();
    };

    const onPointerDown = () => hide();
    const onScroll = () => hide();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onPointerOver);
    document.addEventListener("pointerout", onPointerOut);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onScroll);

    return () => {
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onScroll);
      hide();
    };
  }, []);

  if (!tooltip) return null;

  return (
    <div
      role="tooltip"
      dir="auto"
      className="pointer-events-none fixed z-[70] max-w-xs rounded-lg bg-ink px-2.5 py-1.5 text-center text-xs leading-snug text-paper shadow-lg"
      style={{
        left: tooltip.left,
        top: tooltip.top,
        transform: tooltip.above ? "translate(-50%, -100%)" : "translate(-50%, 0)",
      }}
    >
      {tooltip.text}
    </div>
  );
}
