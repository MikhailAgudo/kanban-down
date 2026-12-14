import { Extension as FromMarkdownExtension, Token } from 'mdast-util-from-markdown';
import {
  asciiAlphanumeric,
  markdownLineEnding,
  markdownLineEndingOrSpace,
} from 'micromark-util-character';
import { Effects, Extension, State } from 'micromark-util-types';

import { getSelf } from './helpers';

const dashCharCode = '-'.charCodeAt(0);

// Obsidian only reads `^id` as a block ID when it ends the line, follows
// whitespace (or starts the line), and uses only letters, numbers and dashes.
// Anything else, such as `E=mc^2` or `$x^2$`, is ordinary text.
function isBlockIdChar(code: number) {
  return asciiAlphanumeric(code) || code === dashCharCode;
}

export function blockidExtension(): Extension {
  const name = 'blockid';
  const startMarker = '^';

  function tokenize(effects: Effects, ok: State, nok: State) {
    let data = false;
    let startMarkerCursor = 0;
    const self = this;

    return start;

    function start(code: number) {
      if (code !== startMarker.charCodeAt(startMarkerCursor)) return nok(code);
      if (self.previous !== null && !markdownLineEndingOrSpace(self.previous)) return nok(code);

      effects.enter(name as any);
      effects.enter(`${name}Marker` as any);

      return consumeStart(code);
    }

    function consumeStart(code: number) {
      if (startMarkerCursor === startMarker.length) {
        effects.exit(`${name}Marker` as any);
        return consumeData(code);
      }

      if (code !== startMarker.charCodeAt(startMarkerCursor)) {
        return nok(code);
      }

      effects.consume(code);
      startMarkerCursor++;

      return consumeStart;
    }

    function consumeData(code: number) {
      effects.enter(`${name}Data` as any);
      effects.enter(`${name}Target` as any);
      return consumeTarget(code);
    }

    function consumeTarget(code: number) {
      if (markdownLineEnding(code) || code === null) {
        if (!data) return nok(code);
        effects.exit(`${name}Target` as any);
        effects.exit(`${name}Data` as any);
        effects.exit(name as any);

        return ok(code);
      }

      if (!isBlockIdChar(code)) {
        return nok(code);
      }

      data = true;
      effects.consume(code);

      return consumeTarget;
    }
  }

  const call = { tokenize: tokenize };

  return {
    text: { [startMarker.charCodeAt(0)]: call },
  };
}

export function blockidFromMarkdown(): FromMarkdownExtension {
  const name = 'blockid';

  function enter(token: Token) {
    this.enter(
      {
        type: name,
        value: null,
      },
      token
    );
  }

  function exitTarget(token: Token) {
    const target = this.sliceSerialize(token);
    const current = getSelf(this.stack);

    (current as any).value = target;
  }

  function exit(token: Token) {
    this.exit(token);
  }

  return {
    enter: {
      [name]: enter,
    },
    exit: {
      [`${name}Target`]: exitTarget,
      [name]: exit,
    },
  };
}
