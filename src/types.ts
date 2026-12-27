export type TransferMode = 'p2p' | 'gmail';
export type TransportPath = 'webrtc' | 'relay';
export type AppTab = 'transfer' | 'photos' | 'history' | 'install';
export type QualityMode = 'original' | 'balanced';

export interface PeerInfo {
  peerId: string;
  displayName: string;
  emailHint: string;
  deviceLabel: string;
  joinedAt: number;
  connectionState?: 'connecting' | 'connected' | 'relay' | 'failed';
}

export interface QueuedPhoto {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  previewUrl: string;
  width?: number;
  height?: number;
  status: 'ready' | 'sending' | 'sent' | 'error';
  progress: number;
}

export interface ReceivedPhoto {
  id: string;
  name: string;
  size: number;
  type: string;
  blob: Blob;
  url: string;
  senderEmail: string;
  receivedAt: number;
  transport: TransportPath;
  saved: boolean;
}

export interface TransferProgressState {
  active: boolean;
  direction: 'send' | 'receive';
  fileName: string;
  fileIndex: number;
  totalFiles: number;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  transport: TransportPath;
}

export interface HistoryRecord {
  id: string;
  direction: 'sent' | 'received';
  mode: 'p2p-webrtc' | 'p2p-relay' | 'gmail-share' | 'zip-pack';
  myEmail: string;
  peerEmail: string;
  roomCode: string;
  fileCount: number;
  totalBytes: number;
  timestamp: number;
  sampleNames: string[];
}

export interface SavedPair {
  myEmail: string;
  peerEmail: string;
  lastUsed: number;
}
