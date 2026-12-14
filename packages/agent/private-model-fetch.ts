/** Bound private inference HTTP responses without logging prompts or credentials. */
export function createPrivateModelFetch(
  fetchImpl: typeof fetch = globalThis.fetch,
  maximumBytes = 2 * 1024 * 1024,
): typeof fetch {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0)
    throw new Error("Invalid model response limit.");
  return async (input, init) => {
    let response: Response;
    try {
      response = await fetchImpl(input, { ...init, redirect: "error" });
    } catch {
      // Provider errors may contain a private URL or request headers.
      throw new Error("Model request failed.");
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new Error("Model redirect refused.");
    }
    if (!response.ok) {
      // SDK errors can be persisted by the durable engine. Never let a provider's
      // error body (which may echo prompts or credentials) become that error.
      await response.body?.cancel();
      return Response.json(
        { error: { message: "Model request failed." } },
        { status: response.status },
      );
    }
    if (!response.body) return response;
    const reader = response.body.getReader();
    let received = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (chunk.done) {
            controller.close();
            return;
          }
          received += chunk.value.byteLength;
          if (received > maximumBytes) {
            await reader.cancel();
            controller.error(new Error("Model response exceeded its limit."));
            return;
          }
          controller.enqueue(chunk.value);
        } catch {
          controller.error(new Error("Model response failed."));
        }
      },
      cancel() {
        return reader.cancel();
      },
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
}
