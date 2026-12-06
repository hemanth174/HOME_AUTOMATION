function copyWithDocumentCommand(text) {
  const activeElement = document.activeElement;
  const selection = document.getSelection();
  const selectedRanges = [];
  if (selection) {
    for (let index = 0; index < selection.rangeCount; index += 1) {
      selectedRanges.push(selection.getRangeAt(index).cloneRange());
    }
  }

  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.setAttribute('aria-hidden', 'true');
  input.style.position = 'fixed';
  input.style.inset = '0 auto auto 0';
  input.style.width = '1px';
  input.style.height = '1px';
  input.style.padding = '0';
  input.style.border = '0';
  input.style.opacity = '0';
  input.style.pointerEvents = 'none';
  document.body.appendChild(input);
  input.focus({ preventScroll: true });
  input.select();
  input.setSelectionRange(0, input.value.length);

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } finally {
    input.remove();
    if (selection) {
      selection.removeAllRanges();
      selectedRanges.forEach((range) => selection.addRange(range));
    }
    if (activeElement instanceof HTMLElement) activeElement.focus({ preventScroll: true });
  }
  return copied;
}

export async function copyTextToClipboard(value) {
  const text = String(value ?? '');
  if (!text) throw new Error('There is nothing to copy.');
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Clipboard access is unavailable.');
  }

  if (window.vikatechDesktop?.copyToClipboard) {
    try {
      if (await window.vikatechDesktop.copyToClipboard(text)) return true;
    } catch {}
  }

  if (window.VikaTechNative?.copyToClipboard) {
    try {
      if (window.VikaTechNative.copyToClipboard(text)) return true;
    } catch {}
  }

  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }

  if (copyWithDocumentCommand(text)) return true;
  throw new Error('Could not copy to the clipboard.');
}
