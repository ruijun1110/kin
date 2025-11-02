export async function POST(request: Request) {
  try {
    const sdp = await request.text();
    console.log("Body in session route", sdp);

    if (!sdp) {
      throw new Error("SDP is required");
    }

    const sessionConfig = JSON.stringify({
      type: "realtime",
      model: "gpt-realtime",
      audio: { output: { voice: "marin" } },
    });

    const fd = new FormData();
    fd.set("sdp", sdp);
    fd.set("session", sessionConfig);

    const apiKey =
      process.env.OPENAI_API_KEY || process.env.METORIAL_OPENAI_API_KEY;

    if (!apiKey) {
      console.error("OPENAI_API_KEY is not configured");
      return new Response(JSON.stringify({ error: "API key not configured" }), {
        status: 500,
      });
    }

    const r = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: fd,
    });

    if (!r.ok) {
      const errorText = await r.text();
      console.error("OpenAI API error:", r.status, errorText);
      return new Response(
        JSON.stringify({ error: "Failed to create session" }),
        { status: r.status }
      );
    }

    const answerSdp = await r.text();
    console.log("🔑 SDP response");
    console.log(answerSdp);
    return new Response(answerSdp, { status: 200 });
  } catch (error) {
    console.log("⚠️ Error in session route", (error as Error).message);
    return new Response("Internal Server Error", { status: 500 });
  }
}
