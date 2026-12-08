import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { currentUser, readOwnProfile } from "@/lib/auth-server";
import { can } from "@/lib/permissions";

export const runtime = "nodejs";

const BUCKET = "pod";
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Uploads a proof-of-delivery photo.
 *
 * The browser used to upload this straight to Supabase Storage with the anon
 * key, relying on a storage RLS policy to decide whether the write was
 * allowed. That policy has to stay exactly as strict, because the path is
 * chosen by the server and the caller must not be able to write outside its
 * own organisation.
 *
 * Now the file comes here. The same rules are enforced server-side, before
 * the bytes are stored:
 *
 *   - the caller must be signed in and belong to an organisation;
 *   - the path must sit inside the caller's own organisation folder;
 *   - the caller must be allowed to attach proof to that dispatch;
 *   - the file must be an image and within the size limit.
 *
 * The upload itself still uses the caller's own session, so the storage RLS
 * policy applies on top of these checks rather than being replaced by them.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const profile = await readOwnProfile(user);
  if (!profile.org_id) {
    return NextResponse.json(
      { error: "Not authenticated or no organization" },
      { status: 403 },
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const path = String(form.get("path") ?? "");
  const file = form.get("file");

  if (!path || !(file instanceof File)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  // The path convention is {org_id}/{dispatch_id}/{uuid}.jpg. The organisation
  // segment must be the caller's own, and the extension must be .jpg, so a
  // caller cannot write to another organisation's folder or plant a file that
  // is not the JPEG the confirm step expects.
  const segments = path.split("/");
  const [orgSegment, dispatchId, fileName] = segments;

  if (
    segments.length !== 3 ||
    orgSegment !== profile.org_id ||
    !dispatchId ||
    !fileName ||
    !fileName.endsWith(".jpg")
  ) {
    return NextResponse.json({ error: "Invalid upload path" }, { status: 400 });
  }

  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "That photo is too large. Please take it again." },
      { status: 400 },
    );
  }

  if (!file.type.startsWith("image/")) {
    return NextResponse.json(
      { error: "That file is not a photo." },
      { status: 400 },
    );
  }

  // The same permission rule the confirm step applies: a driver may only add
  // proof for a run assigned to them, and nobody may add proof before the
  // run has been picked up.
  const supabase = await createClient();

  const { data: dispatch } = await supabase
    .from("dispatches")
    .select("id, org_id, status, assigned_to")
    .eq("id", dispatchId)
    .eq("org_id", profile.org_id)
    .maybeSingle();

  if (!dispatch) {
    return NextResponse.json({ error: "Dispatch not found" }, { status: 404 });
  }

  const role = profile.role;
  const maySubmit = can(role, "dispatch.pod");
  const maySubmitAny = can(role, "dispatch.status.all");
  const assignedToCaller = dispatch.assigned_to === user.id;

  if (!maySubmit || (!maySubmitAny && !assignedToCaller)) {
    return NextResponse.json(
      { error: "This dispatch is not assigned to you." },
      { status: 403 },
    );
  }

  const officeStatuses = ["assigned", "in_transit", "delivered_pending", "delivered"];
  const driverStatuses = ["in_transit", "delivered_pending"];
  const allowed = maySubmitAny ? officeStatuses : driverStatuses;

  if (!allowed.includes(dispatch.status)) {
    return NextResponse.json(
      {
        error:
          dispatch.status === "assigned"
            ? "Mark this run as picked up before sending delivery proof."
            : "This run cannot take delivery proof from its current state.",
      },
      { status: 400 },
    );
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });

  if (uploadError) {
    return NextResponse.json(
      { error: "Upload failed. Please check your connection and try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true, path });
}
