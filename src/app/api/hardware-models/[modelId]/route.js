const MODEL_SOURCES = {
  'esp32-30pin': 'https://www.innerscene.com/api/library/esp32-devkit-board-bef73658/download',
  'esp8266-nodemcu': 'https://www.innerscene.com/api/library/nodemcu-compatible-esp8266-wi-fi-development-board-0b650e85/download'
};

export const runtime = 'nodejs';
export const revalidate = 86400;

export async function GET(_request, context) {
  const { modelId } = await context.params;
  const source = MODEL_SOURCES[modelId];

  if (!source) {
    return Response.json({ error: 'Unknown hardware model.' }, { status: 404 });
  }

  try {
    const upstream = await fetch(source, { cache: 'force-cache', redirect: 'follow' });
    if (!upstream.ok) {
      return Response.json({ error: 'The 3D model source is unavailable.' }, { status: 502 });
    }

    const model = await upstream.arrayBuffer();
    if (model.byteLength < 16) {
      return Response.json({ error: 'The 3D model source returned an invalid file.' }, { status: 502 });
    }

    return new Response(model, {
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
      }
    });
  } catch (error) {
    console.error('Hardware model proxy failed:', modelId, error);
    return Response.json({ error: 'Unable to fetch the 3D model.' }, { status: 502 });
  }
}
