const github = document.getElementById("github-link");

/**
 * Point "View source" at the repo when known; otherwise keep a neutral hash.
 * Replace with your real GitHub URL after you push.
 */
if (github instanceof HTMLAnchorElement) {
  // TODO: replace with your real repo URL after you push
  github.href = "https://github.com/";
  github.title = "Add your GitHub repo URL in landing/main.js";
}

const reveal = document.querySelectorAll(".band, .split, .trust, .install");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
  );
  for (const el of reveal) {
    el.classList.add("will-reveal");
    io.observe(el);
  }
}
