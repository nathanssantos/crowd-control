import { MAX_ATTACHMENTS_PER_REQUEST } from '@crowd-control/protocol';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { ApiError } from '../../api/errors.ts';
import { sizesOfControls } from '../../testing/controlSizes.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { oversizedPngFile, PNG_BASE64, pngFile } from '../../testing/files.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Composer } from './Composer.tsx';

function renderComposer(working = false) {
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
  renderWithPanel(<Composer sessionId="s1" projectId="p1" working={working} />, {
    client: fakeClient({ createRequest }),
  });
  const field = screen.getByRole('textbox', { name: 'Mensagem para o agente' });
  return { createRequest, field, user: userEvent.setup() };
}

describe('composer of a session', () => {
  it('Enter sends the message to the session being viewed', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, 'Finish this{Enter}');
    expect(createRequest).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Finish this',
      target: { kind: 'session', sessionId: 's1' },
      attachments: [],
    });
  });

  it('Shift+Enter breaks the line instead of sending', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, 'first{Shift>}{Enter}{/Shift}second');
    expect(createRequest).not.toHaveBeenCalled();
    expect(field).toHaveValue('first\nsecond');
  });

  it('Enter during text composition does not send', () => {
    const { createRequest, field } = renderComposer();
    fireEvent.change(field, { target: { value: 'にほ' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('an empty message is not sent', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, '   {Enter}');
    expect(createRequest).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  it('a pasted image becomes an attachment and is sent as base64', async () => {
    const { createRequest, field, user } = renderComposer();
    fireEvent.paste(field, { clipboardData: { files: [pngFile()] } });
    expect(await screen.findByRole('img', { name: 'print.png' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        text: '',
        attachments: [{ name: 'print.png', mediaType: 'image/png', dataBase64: PNG_BASE64 }],
      }),
    );
  });

  it('a dropped image becomes an attachment', async () => {
    const { field } = renderComposer();
    fireEvent.drop(field, { dataTransfer: { files: [pngFile('dropped.png')] } });
    expect(await screen.findByRole('img', { name: 'dropped.png' })).toBeInTheDocument();
  });

  it('an image chosen in the file picker becomes an attachment', async () => {
    const { user } = renderComposer();
    await user.upload(screen.getByLabelText('Escolher imagens'), pngFile('picked.png'));
    expect(await screen.findByRole('img', { name: 'picked.png' })).toBeInTheDocument();
  });

  it('a removed attachment is not sent', async () => {
    const { createRequest, field, user } = renderComposer();
    fireEvent.paste(field, { clipboardData: { files: [pngFile()] } });
    await user.click(await screen.findByRole('button', { name: 'Remover print.png' }));
    await user.type(field, 'no image{Enter}');
    expect(createRequest).toHaveBeenCalledWith(expect.objectContaining({ attachments: [] }));
  });

  it('a file over the size limit is refused with a message', async () => {
    const { field } = renderComposer();
    fireEvent.paste(field, { clipboardData: { files: [oversizedPngFile()] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('A imagem passa de 10 MB.');
    expect(screen.queryByRole('img', { name: 'huge.png' })).toBeNull();
  });

  it('a file that is not an accepted image is refused with a message', async () => {
    const { field } = renderComposer();
    const text = new File(['log'], 'build.log', { type: 'text/plain' });
    fireEvent.paste(field, { clipboardData: { files: [text] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Só dá para anexar imagem PNG, JPEG, WebP ou GIF.',
    );
  });

  it('an attachment beyond the limit of the request is refused with a message', async () => {
    const { field } = renderComposer();
    const files = Array.from({ length: MAX_ATTACHMENTS_PER_REQUEST + 1 }, (_unused, index) =>
      pngFile(`print-${index}.png`),
    );
    fireEvent.paste(field, { clipboardData: { files } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Um pedido leva no máximo 8 anexos.',
    );
    await waitFor(() => {
      expect(screen.getAllByRole('img')).toHaveLength(MAX_ATTACHMENTS_PER_REQUEST);
    });
  });

  it('pasted text stays in the field and attaches nothing', () => {
    const { field } = renderComposer();
    const pasteWasNotCancelled = fireEvent.paste(field, { clipboardData: { files: [] } });
    expect(pasteWasNotCancelled).toBe(true);
  });

  it('the message and its attachments are cleared once the service accepts them', async () => {
    const { field, user } = renderComposer();
    fireEvent.paste(field, { clipboardData: { files: [pngFile()] } });
    await screen.findByRole('img', { name: 'print.png' });
    await user.type(field, 'Finish this{Enter}');
    await waitFor(() => {
      expect(field).toHaveValue('');
    });
    expect(screen.queryByRole('img', { name: 'print.png' })).toBeNull();
  });

  it('a message the service refused stays in the field with the error', async () => {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockRejectedValue(new ApiError(500, 'internal', 'The session is gone.'));
    renderWithPanel(<Composer sessionId="s1" projectId="p1" working={false} />, {
      client: fakeClient({ createRequest }),
    });
    const field = screen.getByRole('textbox', { name: 'Mensagem para o agente' });
    await userEvent.setup().type(field, 'Finish this{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The session is gone.');
    expect(field).toHaveValue('Finish this');
  });

  it('while the session works the message goes with the default priority', async () => {
    const { createRequest, field, user } = renderComposer(true);
    await user.type(field, 'One more thing{Enter}');
    expect(createRequest).toHaveBeenCalledWith(expect.objectContaining({ priority: 'next' }));
  });

  it('while the session works the chosen priority goes with the message', async () => {
    const { createRequest, field, user } = renderComposer(true);
    await user.click(screen.getByRole('combobox', { name: 'Quando entregar' }));
    await user.click(await screen.findByRole('option', { name: 'Mandar agora' }));
    await user.type(field, 'Stop and read this{Enter}');
    expect(createRequest).toHaveBeenCalledWith(expect.objectContaining({ priority: 'now' }));
  });

  it('a session that is not working offers no priority', () => {
    renderComposer(false);
    expect(screen.queryByRole('combobox', { name: 'Quando entregar' })).toBeNull();
  });

  it('holds the attachment, the delivery and the sending, in this order, and no engine', () => {
    renderComposer(true);
    expect(screen.queryByRole('button', { name: /^Motor: / })).toBeNull();
    const attach = screen.getByRole('button', { name: 'Anexar imagem' });
    const delivery = screen.getByRole('combobox', { name: 'Quando entregar' });
    const send = screen.getByRole('button', { name: 'Enviar' });
    expect(attach.compareDocumentPosition(delivery)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(delivery.compareDocumentPosition(send)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('the attachment, the delivery and the sending have one size', () => {
    renderComposer(true);
    expect(
      sizesOfControls([
        screen.getByRole('button', { name: 'Anexar imagem' }),
        screen.getByRole('combobox', { name: 'Quando entregar' }),
        screen.getByRole('button', { name: 'Enviar' }),
      ]),
    ).toEqual(['md']);
  });
});

describe('composer squeezed to one line', () => {
  function renderCompact() {
    const createRequest = vi
      .fn<ApiClient['createRequest']>()
      .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
    renderWithPanel(<Composer sessionId="s1" projectId="p1" working={false} compact />, {
      client: fakeClient({ createRequest }),
    });
    return { createRequest, user: userEvent.setup() };
  }

  it('keeps the field, the attachment and the sending', () => {
    renderCompact();
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toHaveAttribute(
      'rows',
      '1',
    );
    expect(screen.getByRole('button', { name: 'Anexar imagem' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeInTheDocument();
  });

  it('still sends the message, leaving the engine of the session as it is', async () => {
    const { createRequest, user } = renderCompact();
    await user.type(screen.getByRole('textbox', { name: 'Mensagem para o agente' }), 'Go on');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(createRequest).toHaveBeenCalledWith({
      projectId: 'p1',
      text: 'Go on',
      target: { kind: 'session', sessionId: 's1' },
      attachments: [],
    });
  });

  it('what was typed stays when the composer goes back to its full size', async () => {
    const createRequest = vi.fn<ApiClient['createRequest']>();
    function Resizable() {
      const [compact, setCompact] = useState(true);
      return (
        <>
          <Composer sessionId="s1" projectId="p1" working={false} compact={compact} />
          <button
            onClick={() => {
              setCompact(false);
            }}
          >
            grow
          </button>
        </>
      );
    }
    renderWithPanel(<Resizable />, { client: fakeClient({ createRequest }) });
    const user = userEvent.setup();
    await user.type(
      screen.getByRole('textbox', { name: 'Mensagem para o agente' }),
      'Half a thought',
    );
    await user.click(screen.getByRole('button', { name: 'grow' }));
    expect(screen.getByRole('textbox', { name: 'Mensagem para o agente' })).toHaveValue(
      'Half a thought',
    );
  });
});
