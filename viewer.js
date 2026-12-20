// The URL fragment stays out of HTTP requests. This origin serves no editor resources.
const key = location.hash.slice(1);
let generation = 0,
  timeout;
function blank() {
  generation++;
  document.body.replaceChildren();
}
function connect() {
  const socket = new WebSocket("ws://" + location.host + "/feed");
  socket.onopen = () => socket.send(key);
  socket.onmessage = async ({ data }) => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      blank();
      socket.close();
    }, 15000);
    if (data === "ping") {
      socket.send("pong");
      return;
    }
    const { sequence, image } = JSON.parse(data);
    const ticket = ++generation;
    if (!image) blank();
    else {
      const next = new Image();
      next.src = URL.createObjectURL(new Blob([image], { type: "image/svg+xml" }));
      try {
        await next.decode();
        if (ticket !== generation || socket.readyState !== 1) return;
        document.body.replaceChildren(next);
      } catch {
        if (ticket === generation) blank();
        return;
      } finally {
        URL.revokeObjectURL(next.src);
      }
    }
    if (socket.readyState === 1) socket.send(String(sequence));
  };
  socket.onclose = ({ code }) => {
    generation++;
    if (code === 1008) blank();
    else setTimeout(connect, 1000);
  };
}
if (/^[\da-f]{48}$/.test(key)) connect();
