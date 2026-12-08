export type Role = "ADMIN" | "STUDENT";
export type User = {
  id: string; fullName: string; email: string; role: Role;
  createdAt?: string; lastLoginAt?: string | null;
};
export type FileItem = {
  id: string; originalName: string; description: string; mimeType: string;
  sizeBytes: number; sha256: string; status: string; createdAt: string; updatedAt: string;
  sharedWithAllStudents?: boolean;
  permissions?: Array<{ userId: string; canView: boolean; canEdit: boolean; canDownload: boolean; suspended: boolean }>
    | { userId: string; canView: boolean; canEdit: boolean; canDownload: boolean; suspended: boolean };
};
