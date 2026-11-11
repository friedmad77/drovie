const steps = [
  {
    query: "dune",
    title: "Dune: Part Two",
    status: "Find something your household keeps talking about.",
  },
  {
    query: "dark knight",
    title: "The Dark Knight",
    status: "Request it with a note so the queue has context.",
  },
  {
    query: "ready",
    title: "Mad Max: Fury Road",
    status: "Ready for movie night.",
  },
];

const stepButtons = [...document.querySelectorAll(".step")];
const query = document.querySelector("#workflow-query");
const title = document.querySelector("#workflow-title-card");
const addRequest = document.querySelector(".add-request");

const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)"
).matches;

// Track the pending crossfade timer so rapid clicks don't leave stale commits
// in flight. Each new step click cancels the previous timer.
let stepTimer = 0;

// Apply the new step text, optionally crossfading the three text targets so
// the swap doesn't snap. Reduced-motion users get an instant swap.
function applyStep(index) {
  const step = steps[index];
  const targets = [query, title, addRequest].filter(Boolean);

  stepButtons.forEach((button, buttonIndex) => {
    const selected = buttonIndex === index;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
  });

  const commit = () => {
    if (query) query.textContent = step.query;
    if (title) title.textContent = step.title;
    if (addRequest) addRequest.textContent = step.status;
  };

  // Cancel any in-flight commit from a previous rapid click.
  if (stepTimer) {
    window.clearTimeout(stepTimer);
    stepTimer = 0;
  }

  if (prefersReducedMotion || targets.length === 0) {
    targets.forEach((el) => el.classList.remove("workflow-text-leaving"));
    commit();
    return;
  }

  targets.forEach((el) => el.classList.add("workflow-text-leaving"));
  // Wait one transition tick (~200ms, matches CSS) then swap text and fade back.
  stepTimer = window.setTimeout(() => {
    commit();
    targets.forEach((el) => el.classList.remove("workflow-text-leaving"));
    stepTimer = 0;
  }, 200);
}

stepButtons.forEach((button) => {
  button.addEventListener("click", () => {
    applyStep(Number(button.dataset.step));
  });
});

// (Hero load choreography is pure CSS — no JS trigger needed.)

// Scroll-triggered section reveals. Progressive enhancement: only opt sections
// into the hidden initial state once we've confirmed JS + IntersectionObserver
// are available. Without this, a JS failure would leave sections invisible.
const revealTargets = document.querySelectorAll(".reveal-on-scroll");
if (revealTargets.length > 0) {
  const supportsObserver = typeof IntersectionObserver !== "undefined";

  if (!prefersReducedMotion && supportsObserver) {
    // Mark the document as JS-reveal-ready BEFORE creating the observer so the
    // CSS hidden state applies in time for the transition to play.
    document.documentElement.classList.add("js-reveal-ready");

    // Sections already partially in the viewport on init (tall monitors, anchor
    // deep links like /#how-it-works) should be revealed immediately — no flash.
    const viewportHeight =
      window.innerHeight || document.documentElement.clientHeight;
    revealTargets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < viewportHeight) {
        el.classList.add("is-in-view");
      }
    });

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in-view");
            io.unobserve(entry.target);
          }
        });
      },
      {
        threshold: 0.15,
        rootMargin: "0px 0px -8% 0px",
      }
    );
    revealTargets.forEach((el) => {
      if (!el.classList.contains("is-in-view")) io.observe(el);
    });
  }
  // If observer unsupported OR reduced motion is on, we never add
  // .js-reveal-ready, so the sections stay visible by default.
}
