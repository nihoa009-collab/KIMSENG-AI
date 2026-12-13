import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import {
  getPublicVoiceEngineStatus,
  saveVoiceEngineConfig,
  type VoiceEngineConfigUpdateInput,
} from "@/lib/voice-engine-config";

export async function GET() {
  await connection();
  const status = await getPublicVoiceEngineStatus();
  return NextResponse.json({ ok: true, status }, { headers: NO_STORE_PRIVATE_HEADERS });
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as VoiceEngineConfigUpdateInput;
    const status = await saveVoiceEngineConfig(body ?? {});
    return NextResponse.json({ ok: true, status }, { headers: NO_STORE_PRIVATE_HEADERS });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message: error instanceof Error ? error.message : "Failed to save voice engine settings.",
      },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
}
