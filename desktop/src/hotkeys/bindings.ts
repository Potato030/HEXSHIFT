export function hotkeyFromEvent(
  event: Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & {
    location?: number;
  },
  selected = 0
): { vk: number; mod: number } | null {
  if (event.metaKey || ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return null;
  const mod = (selected & 7) | (event.ctrlKey ? 2 : 0) | (event.altKey ? 1 : 0) | (event.shiftKey ? 4 : 0);
  let vk = 0;
  const navigation = [
    'Insert',
    'End',
    'ArrowDown',
    'PageDown',
    'ArrowLeft',
    'Clear',
    'ArrowRight',
    'Home',
    'ArrowUp',
    'PageUp',
  ];
  if (event.location === 3 && navigation.includes(event.key)) vk = 96 + navigation.indexOf(event.key);
  else if (event.location === 3 && /^[0-9]$/.test(event.key)) vk = 96 + Number(event.key);
  else if (/^Numpad[0-9]$/.test(event.code)) vk = 96 + Number(event.code.slice(-1));
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) vk = 111 + Number(event.code.slice(1));
  else if (/^Key[A-Z]$/.test(event.code)) vk = event.code.charCodeAt(3);
  else if (/^Digit[0-9]$/.test(event.code)) vk = event.code.charCodeAt(5);
  else
    vk =
      (
        {
          NumpadMultiply: 106,
          NumpadAdd: 107,
          NumpadSubtract: 109,
          NumpadDecimal: 110,
          NumpadDivide: 111,
          Space: 32,
          Insert: 45,
          Home: 36,
          End: 35,
          PageUp: 33,
          PageDown: 34,
          ArrowLeft: 37,
          ArrowUp: 38,
          ArrowRight: 39,
          ArrowDown: 40,
          Minus: 189,
          Equal: 187,
          BracketLeft: 219,
          BracketRight: 221,
          Backslash: 220,
          Semicolon: 186,
          Quote: 222,
          Comma: 188,
          Period: 190,
          Slash: 191,
          Backquote: 192,
        } as Record<string, number>
      )[event.code] || 0;
  // Remote keyboards may supply a logical key without a hardware scan code.
  if (!vk && /^F([1-9]|1[0-9]|2[0-4])$/.test(event.key)) vk = 111 + Number(event.key.slice(1));
  if (!vk && mod && /^[a-z0-9]$/i.test(event.key)) vk = event.key.toUpperCase().charCodeAt(0);
  return vk && (vk >= 96 || mod) ? { vk, mod } : null;
}
