import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase/firebaseConfig';

const campaignsCollection = collection(db, 'campaigns');
const LOCAL_STORAGE_KEY = 'pex_saved_campaigns';
const LOCAL_ONLY_PREFIX = 'camp_';
const FIRESTORE_TIMEOUT_MS = 8000;

export interface CampaignItem {
  id?: string;
  name: string;
  channel: string;
  url: string;
  source: string;
  medium?: string;
  campaign?: string;
  content?: string;
  timestamp?: any;
  createdAt?: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  let timerId: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
}

export function getLocalCampaigns(): CampaignItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalCampaigns(items: CampaignItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // silent
  }
}

export async function createCampaign(payload: Omit<CampaignItem, 'id'>): Promise<CampaignItem> {
  const createdAt = new Date().toISOString();
  const localBase: Omit<CampaignItem, 'id'> = {
    ...payload,
    createdAt,
  };

  let id: string;
  try {
    const docRef = await withTimeout(
      addDoc(campaignsCollection, {
        ...localBase,
        timestamp: serverTimestamp(),
      }),
      FIRESTORE_TIMEOUT_MS,
      'Tempo limite excedido ao salvar campanha no Firestore.'
    );
    id = docRef.id;
  } catch (err) {
    console.warn('Erro ao salvar campanha no Firestore, mantendo cópia local:', err);
    id = LOCAL_ONLY_PREFIX + Date.now();
  }

  const createdItem: CampaignItem = { id, ...localBase };
  const local = getLocalCampaigns().filter((item) => item.id !== id);
  saveLocalCampaigns([createdItem, ...local]);

  return createdItem;
}

export async function getAllCampaigns(maxLimit: number = 50): Promise<CampaignItem[]> {
  try {
    const q = query(campaignsCollection, orderBy('createdAt', 'desc'), limit(maxLimit));
    const snap = await withTimeout(
      getDocs(q),
      FIRESTORE_TIMEOUT_MS,
      'Tempo limite excedido ao carregar campanhas do Firestore.'
    );
    const fromFirestore = snap.docs.map((d) => ({ id: d.id, ...d.data() })) as CampaignItem[];

    const localOnly = getLocalCampaigns().filter((item) => item.id?.startsWith(LOCAL_ONLY_PREFIX));
    const merged = [...localOnly, ...fromFirestore].slice(0, maxLimit);
    saveLocalCampaigns(merged);
    return merged;
  } catch (e) {
    console.warn('Erro ao ler campanhas do Firestore, lendo local:', e);
    return getLocalCampaigns();
  }
}

export async function deleteCampaign(campaignId: string): Promise<void> {
  if (!campaignId.startsWith(LOCAL_ONLY_PREFIX)) {
    const docRef = doc(db, 'campaigns', campaignId);
    await withTimeout(
      deleteDoc(docRef),
      FIRESTORE_TIMEOUT_MS,
      'Tempo limite excedido ao remover campanha do Firestore.'
    );
  }

  const filtered = getLocalCampaigns().filter((item) => item.id !== campaignId);
  saveLocalCampaigns(filtered);
}
