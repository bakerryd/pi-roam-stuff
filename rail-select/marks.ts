import { useEffect } from "react";

/** Applies `css` while given. The page's CSP refuses a `<style>` element: it is a constructed style sheet instead. */
export function useMarks(css: string | undefined): void {
	useEffect(() => {
		if (css === undefined) return;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [css]);
}
