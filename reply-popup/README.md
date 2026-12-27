# Reply popup

Select words in an answer to reply to them: add the reply to your message as a chip you can edit, or send it to the
agent right away.

## For people

- Select words in an answer, then press **Reply** beside them. They stay highlighted while the popup is open.
- **+** (Enter) adds the reply to your message as a chip. Press the chip to edit it (✓ or Enter saves), × to remove it.
  Several replies fit in one message.
- **↑** (⌘Enter, Ctrl+Enter elsewhere) sends the reply to the agent right away, without your draft.
- Shift+Enter adds a line; Escape closes the popup. In a sent message, press the chip to see the whole reply.

## For agents

A chip arrives as a mention of type `yren.reply-popup.reply`: its `<mention>` block has the reply and the words quoted.
One sent with ↑ is a message with the words as a Markdown quote, then the reply.
