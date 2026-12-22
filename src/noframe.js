/* The editor holds unpublished work, so it never runs inside another website. (The viewer may.) */
if (window.top !== window.self) { document.documentElement.replaceChildren(); throw new Error('The editor does not run inside another website.'); }
