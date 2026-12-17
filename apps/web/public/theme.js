let preference = "system";
try {
	preference = localStorage.getItem("academy.theme") || preference;
} catch {}
document.documentElement.classList.toggle(
	"dark",
	preference === "dark" ||
		(preference === "system" &&
			matchMedia("(prefers-color-scheme: dark)").matches),
);
