import { http } from "@/shared/api";
import type { Upload } from "@/shared/api/generated/model";

export async function uploadPhotos(files: File[]) {
  const names: string[] = [];
  let error: unknown = null;
  for (const file of files) {
    try {
      const { data } = await http.post<Upload>("/api/uploads", file, { headers: { "Content-Type": file.type } });
      names.push(data.name);
    } catch (e) {
      error = e;
      break;
    }
  }
  return { names, error };
}
