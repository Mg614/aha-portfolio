export type InputSource = 'text' | 'voice' | 'mixed';
export type VoiceDraft = { text: string; spoken: readonly boolean[] };

export const emptyVoiceDraft: VoiceDraft = { text: '', spoken: [] };

export function editVoiceDraft(draft: VoiceDraft, text: string): VoiceDraft {
  if (!draft.spoken.length || !text) return { text, spoken: [] };
  let prefix = 0;
  while (prefix < draft.text.length && prefix < text.length && draft.text[prefix] === text[prefix]) prefix++;
  let suffix = 0;
  while (suffix < draft.text.length - prefix && suffix < text.length - prefix &&
    draft.text[draft.text.length - 1 - suffix] === text[text.length - 1 - suffix]) suffix++;
  return {
    text,
    spoken: [
      ...draft.spoken.slice(0, prefix),
      ...Array<boolean>(text.length - prefix - suffix).fill(false),
      ...draft.spoken.slice(draft.text.length - suffix),
    ],
  };
}

export function appendVoiceDraft(draft: VoiceDraft, transcript: string): VoiceDraft {
  const separator = draft.text && !/\s$/.test(draft.text) && !/^\s/.test(transcript) ? ' ' : '';
  return {
    text: draft.text + separator + transcript,
    spoken: [
      ...(draft.spoken.length ? draft.spoken : Array<boolean>(draft.text.length).fill(false)),
      ...Array<boolean>(separator.length).fill(false),
      ...Array<boolean>(transcript.length).fill(true),
    ],
  };
}

export function voiceDraftSource(draft: VoiceDraft): InputSource {
  let voice = false;
  let text = false;
  for (let i = 0; i < draft.text.length; i++) {
    if (/\s/.test(draft.text[i])) continue;
    if (draft.spoken[i]) voice = true;
    else text = true;
  }
  return voice && text ? 'mixed' : voice ? 'voice' : 'text';
}
