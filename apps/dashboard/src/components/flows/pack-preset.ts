export const PACK_PRESET_JSON = JSON.stringify(
  {
    ttlSeconds: 1800,
    triggers: [{ type: 'keyword', pattern: 'pack', initialState: 'menu_pack' }],
    states: {
      menu_pack: {
        onEnter: [
          {
            type: 'reply_menu',
            header: 'Available Packs',
            body: 'Reply with a number:',
            items: [
              { number: 1, label: 'Pack Starter', description: 'Essential multi-app tier' },
              { number: 2, label: 'Pack Business', description: 'High volume & automation' },
            ],
          },
        ],
        transitions: [
          {
            on: 'menu_choice',
            match: '1',
            nextState: 'done',
            actions: [{ type: 'reply_text', text: 'Pack Starter selected.' }, { type: 'end' }],
          },
        ],
      },
      done: { transitions: [] },
    },
  },
  null,
  2
);
