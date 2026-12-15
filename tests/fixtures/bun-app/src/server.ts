/** Minimal Bun HTTP handler (fixture for whyslow scan). */
export default {
  port: 3000,
  fetch() {
    return new Response("ok");
  },
};
