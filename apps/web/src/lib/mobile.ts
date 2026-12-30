import { useLayoutEffect } from "react";

// A floating keyboard can shrink the visual viewport without resizing the layout.
export function watchViewport() {
	const viewport = window.visualViewport;
	if (!viewport) return;
	const root = document.documentElement;
	let frame = 0;
	function measure() {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			if (!viewport) return;
			const keyboard =
				viewport.scale === 1 &&
				window.innerHeight - viewport.height > 120 &&
				matchMedia("(max-width: 959px), (pointer: coarse)").matches;
			root.toggleAttribute("data-keyboard", keyboard);
			if (keyboard) {
				root.style.setProperty("--visible-height", `${viewport.height}px`);
				root.style.setProperty("--visible-top", `${viewport.offsetTop}px`);
			} else {
				root.style.removeProperty("--visible-height");
				root.style.removeProperty("--visible-top");
			}
		});
	}
	viewport.addEventListener("resize", measure);
	viewport.addEventListener("scroll", measure);
	measure();
	if (import.meta.hot)
		import.meta.hot.dispose(() => {
			cancelAnimationFrame(frame);
			viewport.removeEventListener("resize", measure);
			viewport.removeEventListener("scroll", measure);
		});
}

// Browser history and detail links keep their own restoration. Remember tab taps only.
let owner = "";
const offsets = new Map<string, number>();
let pending = "";
export function useTabScroll(account: string, key: string) {
	useLayoutEffect(() => {
		if (owner !== account) {
			owner = account;
			offsets.clear();
			pending = "";
		}
		if (pending !== key) {
			pending = "";
			return;
		}
		const top = offsets.get(key) ?? 0;
		const main = document.getElementById("main");
		if (!main || !top) {
			pending = "";
			return;
		}
		const controller = new AbortController();
		const observer = new ResizeObserver(() => {
			if (document.documentElement.scrollHeight - window.innerHeight >= top) {
				window.scrollTo({ top, behavior: "instant" });
				finish();
			}
		});
		const timer = setTimeout(finish, 3500);
		function finish() {
			if (pending === key) pending = "";
			observer.disconnect();
			controller.abort();
			clearTimeout(timer);
		}
		for (const event of ["pointerdown", "wheel", "keydown", "touchstart"])
			window.addEventListener(event, finish, {
				signal: controller.signal,
				passive: true,
			});
		observer.observe(main);
		return () => {
			observer.disconnect();
			controller.abort();
			clearTimeout(timer);
		};
	}, [key, account]);
	return (target: string) => {
		if (location.hash) {
			pending = "";
			return;
		}
		if (target === key) {
			window.scrollTo({
				top: 0,
				behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
					? "instant"
					: "smooth",
			});
			return;
		}
		offsets.set(key, window.scrollY);
		pending = target;
	};
}
