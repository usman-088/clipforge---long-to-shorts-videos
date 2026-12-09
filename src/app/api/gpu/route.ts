import { gpuInfo, nvencStatus, powerStatus } from "@/lib/gpu";
import { ok } from "@/lib/http";

export async function GET() {
  const [info, nvenc, power] = await Promise.all([gpuInfo(), nvencStatus(), powerStatus()]);
  return ok({ ...info, nvenc, onBattery: power.onBattery });
}
