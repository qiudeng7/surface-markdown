export type ThemeMode = 'follow-vscode' | 'light' | 'dark' | 'custom';

export interface CustomColorOverrides {
  background?: string;
  foreground?: string;
  accent?: string;
}

export interface EditorConfig {
  themeMode: ThemeMode;
  customColors: CustomColorOverrides;
  fontFamily: string;
  fontSize: number;
  maxWidth: number;
  imageDir: string;
}

export const DEFAULT_EDITOR_CONFIG: EditorConfig = {
  themeMode: 'follow-vscode',
  customColors: {},
  fontFamily: '',
  fontSize: 15,
  maxWidth: 860,
  imageDir: 'images',
};

export type HostToWebMessage =
  | {
      type: 'doc:init';
      markdown: string;
      rev: number;
      config: EditorConfig;
      fileName: string;
    }
  | {
      type: 'doc:externalUpdate';
      markdown: string;
      rev: number;
    }
  | {
      type: 'doc:saved';
      rev: number;
    }
  | {
      type: 'config:update';
      config: EditorConfig;
    }
  | {
      type: 'asset:resolved';
      requestId: string;
      src: string;
      webviewUri: string | null;
    }
  | {
      type: 'asset:saved';
      requestId: string;
      relativePath: string | null;
      webviewUri: string | null;
      error?: string;
    };

export type WebToHostMessage =
  | {
      type: 'webview:ready';
    }
  | {
      type: 'doc:edit';
      markdown: string;
      rev: number;
    }
  | {
      type: 'asset:resolve';
      requestId: string;
      src: string;
    }
  | {
      type: 'asset:save';
      requestId: string;
      fileName: string;
      mimeType: string;
      base64Data: string;
    }
  | {
      type: 'link:open';
      href: string;
    }
  | {
      type: 'view:switchSource';
    }
  | {
      type: 'view:reload';
    };
