// The timer fills a future window. Every note still starts on the audio clock.
// Offline contexts render faster than wall time and must receive all events
// before startRendering(). Short excerpts also fit in a single batch.
export function scheduleAhead(context, end, enqueue) {
  if (
    !context ||
    typeof context.startRendering === "function" ||
    end - context.currentTime <= 15
  ) {
    enqueue(Infinity);
    return () => {};
  }
  let timer;
  function fill() {
    const through = context.currentTime + 1.25;
    enqueue(through);
    if (through < end) timer = setTimeout(fill, 200);
  }
  fill();
  return () => clearTimeout(timer);
}
