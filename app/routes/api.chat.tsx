import type { Route } from "./+types/api.chat";

export async function action({ request, context }: Route.ActionArgs) {
  const formData = await request.formData();
  const message = formData.get('message') as string;
  
  if (!message) {
    throw new Response("Message is required", { status: 400 });
  }

  try {
    const stream = await context.cloudflare.env.AI.run("@cf/aisingapore/gemma-sea-lion-v4-27b-it" as any, {
      messages: [{ role: "user", content: message }],
      stream: true,
    });

    // Transform the stream to SSE format
    const transformedStream = new ReadableStream({
      async start(controller) {
        const reader = stream.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            const chunk = decoder.decode(value);
            buffer += chunk;
            
            // Process complete lines
            const lines = buffer.split('\n');
            buffer = lines.pop() || ''; // Keep incomplete line in buffer
            
            for (const line of lines) {
              if (line.startsWith('data: ')) {
                const data = line.slice(6);
                if (data === '[DONE]') {
                  controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
                  return;
                }
                
                try {
                  const parsed = JSON.parse(data);
                  if (parsed.choices && parsed.choices[0] && parsed.choices[0].delta && parsed.choices[0].delta.content) {
                    const content = parsed.choices[0].delta.content;
                    if (content) {
                      const sseData = `data: ${JSON.stringify({ response: content })}\n\n`;
                      controller.enqueue(new TextEncoder().encode(sseData));
                    }
                  }
                } catch (e) {
                  console.error('Error parsing Cloudflare SSE:', e);
                }
              }
            }
          }
          
          // Send done signal
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          controller.close();
        } catch (error) {
          console.error('Stream transformation error:', error);
          controller.error(error);
        }
      }
    });

    return new Response(transformedStream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  } catch (error) {
    console.error("AI generation error:", error);
    throw new Response("AI generation failed", { status: 500 });
  }
}