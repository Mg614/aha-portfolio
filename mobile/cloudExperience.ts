import { Platform } from 'react-native';

const cloudURL = process.env.EXPO_PUBLIC_AHA_CLOUD_URL?.replace(/\/$/, '');
export const cloudNative = Platform.OS === 'ios' && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(cloudURL ?? '');
export const cloudWeb = Platform.OS === 'web' && process.env.EXPO_PUBLIC_AHA_UNIFIED_WEB === '1';
export const cloudExperience = cloudWeb || cloudNative;
export const cloudBase = cloudNative ? cloudURL! : '';
let authorization: string | undefined;

export function setCloudInvitation(code: string) {
  authorization = /^[A-Za-z0-9_-]{16,80}$/.test(code)
    ? 'Basic ' + btoa('aha:' + code)
    : undefined;
}

export function experienceFetch(url: string, options?: RequestInit) {
  if (!cloudNative || !url.startsWith(cloudBase + '/api/')) return fetch(url, options);
  const headers = new Headers(options?.headers);
  if (authorization) headers.set('Authorization', authorization);
  return fetch(url, { ...options, headers, redirect: 'error' });
}
