import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'

export const setPlaying = StateEffect.define()

const mark = Decoration.mark({ class: 'cm-playing' })

const playingField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    if (tr.docChanged) deco = deco.map(tr.changes)
    for (const e of tr.effects) {
      if (e.is(setPlaying)) {
        deco = Decoration.set(e.value.map(([from, to]) => mark.range(from, to)), true)
      }
    }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f),
})

const playingTheme = EditorView.theme({
  '.cm-playing': { outline: '2px solid #000', borderRadius: '2px' },
})

export const highlightExtension = [playingField, playingTheme]
