type TauriChannel<T> = {
  onmessage: ((message: T) => void) | null;
};

declare global {
  interface Window {
    __TAURI__: {
      core: {
        invoke<T>(
          command: string,
          args?: Record<string, unknown> | ArrayBuffer | Uint8Array,
          options?: { headers?: Record<string, string> },
        ): Promise<T>;
        Channel: new <T>() => TauriChannel<T>;
      };
      event?: {
        listen<T>(
          event: string,
          handler: (event: { payload: T }) => void,
        ): Promise<() => void>;
      };
    };
  }
}

export const requiredProfileFields = ["name", "email", "phone", "city", "state", "country"] as const;

export function isProfileComplete(profile: Record<(typeof requiredProfileFields)[number], string>): boolean {
  return requiredProfileFields.every((field) => profile[field].trim().length > 0);
}
