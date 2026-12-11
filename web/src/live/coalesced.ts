/** Runs a job one at a time. However often it is asked for meanwhile, it runs once more after. */
export function coalesced(job: () => Promise<void>): () => void {
  let asked = 0;
  let running = false;
  const run = async () => {
    running = true;
    for (let done = 0; done < asked;) {
      done = asked;
      await job();
    }
    asked = 0;
    running = false;
  };
  return () => {
    asked += 1;
    if (!running) void run();
  };
}
