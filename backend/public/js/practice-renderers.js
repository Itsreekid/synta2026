// =====================================================
// Learning engine — activity renderers (student player + admin preview)
// SyntaPractice.render(root, activity) draws the PUBLIC view of an activity (no answer is ever in it) and returns
//   { response() → the JSON the server grades, or null when incomplete; reveal(correction, result) → marks the answer }.
// Text from the activity is always set with textContent (never parsed as HTML).
// =====================================================
(function () {
  if (window.SyntaPractice) return;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function codeBlock(code) {
    var pre = el('pre', 'px-code');
    pre.appendChild(el('code', '', code));
    return pre;
  }

  function prompt(root, view) {
    root.appendChild(el('p', 'px-prompt', view.prompt));
    if (view.code) root.appendChild(codeBlock(view.code));
  }

  function hints(root, view) {
    if (!view.hints || !view.hints.length) return;
    var box = el('details', 'px-hints');
    box.appendChild(el('summary', '', view.hints.length > 1 ? 'Voir les indices' : 'Voir un indice'));
    var list = el('ul');
    view.hints.forEach(function (hint) { list.appendChild(el('li', '', hint)); });
    box.appendChild(list);
    root.appendChild(box);
  }

  function explanation(root, correction) {
    if (!correction || !correction.explanation) return;
    var box = el('div', 'px-explanation');
    box.appendChild(el('p', 'px-explanation-title', 'Explication'));
    box.appendChild(el('p', '', correction.explanation));
    root.appendChild(box);
  }

  var uid = 0;

  // ── Choices ──
  function choices(root, view, multiple) {
    prompt(root, view);
    var name = 'px-choice-' + (++uid);
    var list = el('div', 'px-options');
    list.setAttribute('role', multiple ? 'group' : 'radiogroup');
    var inputs = view.options.map(function (option) {
      var label = el('label', 'px-option');
      var input = el('input');
      input.type = multiple ? 'checkbox' : 'radio';
      input.name = name;
      input.value = option.id;
      label.appendChild(input);
      label.appendChild(el('span', 'px-option-text', option.text));
      list.appendChild(label);
      return input;
    });
    if (multiple) root.appendChild(el('p', 'px-note', 'Plusieurs réponses possibles.'));
    root.appendChild(list);
    hints(root, view);
    return {
      response: function () {
        var chosen = inputs.filter(function (input) { return input.checked; }).map(function (input) { return input.value; });
        if (!chosen.length) return null;
        return multiple ? { answers: chosen } : { answer: chosen[0] };
      },
      reveal: function (correction) {
        var right = multiple ? correction.answers : [correction.answer];
        inputs.forEach(function (input) {
          input.disabled = true;
          var label = input.closest('.px-option');
          if (right.indexOf(input.value) >= 0) label.classList.add('is-right');
          else if (input.checked) label.classList.add('is-wrong');
        });
        explanation(root, correction);
      },
    };
  }

  function trueFalse(root, view) {
    prompt(root, view);
    var name = 'px-tf-' + (++uid);
    var list = el('div', 'px-options px-options-row');
    list.setAttribute('role', 'radiogroup');
    var inputs = [['true', 'Vrai'], ['false', 'Faux']].map(function (pair) {
      var label = el('label', 'px-option px-option-big');
      var input = el('input');
      input.type = 'radio'; input.name = name; input.value = pair[0];
      label.appendChild(input);
      label.appendChild(el('span', 'px-option-text', pair[1]));
      list.appendChild(label);
      return input;
    });
    root.appendChild(list);
    hints(root, view);
    return {
      response: function () {
        var chosen = inputs.filter(function (input) { return input.checked; })[0];
        return chosen ? { answer: chosen.value === 'true' } : null;
      },
      reveal: function (correction) {
        inputs.forEach(function (input) {
          input.disabled = true;
          var label = input.closest('.px-option');
          if ((input.value === 'true') === correction.answer) label.classList.add('is-right');
          else if (input.checked) label.classList.add('is-wrong');
        });
        explanation(root, correction);
      },
    };
  }

  // ── Ordering: move buttons (keyboard and touch friendly, no drag needed) ──
  function ordering(root, view) {
    root.appendChild(el('p', 'px-prompt', view.prompt));
    root.appendChild(el('p', 'px-note', 'Utilise les flèches pour déplacer chaque élément.'));
    var list = el('ol', 'px-order' + (view.code ? ' is-code' : ''));
    var order = view.items.slice();
    function draw(focusId, focusDir) {
      list.textContent = '';
      order.forEach(function (item, index) {
        var row = el('li', 'px-order-item');
        row.dataset.id = item.id;
        row.appendChild(el(view.code ? 'code' : 'span', 'px-order-text', item.text));
        var up = el('button', 'px-icon-btn');
        up.type = 'button'; up.disabled = index === 0;
        up.setAttribute('aria-label', 'Monter « ' + item.text.trim() + ' »');
        up.innerHTML = '<i class="fas fa-arrow-up" aria-hidden="true"></i>';
        var down = el('button', 'px-icon-btn');
        down.type = 'button'; down.disabled = index === order.length - 1;
        down.setAttribute('aria-label', 'Descendre « ' + item.text.trim() + ' »');
        down.innerHTML = '<i class="fas fa-arrow-down" aria-hidden="true"></i>';
        up.addEventListener('click', function () { move(index, -1); });
        down.addEventListener('click', function () { move(index, 1); });
        var tools = el('span', 'px-order-tools');
        tools.appendChild(up); tools.appendChild(down);
        row.appendChild(tools);
        list.appendChild(row);
        if (focusId === item.id) {
          var target = focusDir < 0 ? (up.disabled ? down : up) : (down.disabled ? up : down);
          target.focus();
        }
      });
    }
    function move(index, delta) {
      var item = order.splice(index, 1)[0];
      order.splice(index + delta, 0, item);
      draw(item.id, delta);
    }
    draw();
    root.appendChild(list);
    hints(root, view);
    return {
      response: function () { return { order: order.map(function (item) { return item.id; }) }; },
      reveal: function (correction) {
        Array.prototype.forEach.call(list.children, function (row, index) {
          row.classList.add(correction.order[index] === row.dataset.id ? 'is-right' : 'is-wrong');
          row.querySelectorAll('button').forEach(function (button) { button.disabled = true; });
        });
        var byId = {};
        view.items.forEach(function (item) { byId[item.id] = item.text; });
        var answer = el('ol', 'px-answer-list' + (view.code ? ' is-code' : ''));
        correction.order.forEach(function (id) { answer.appendChild(el('li', '', byId[id])); });
        var box = el('div', 'px-answer');
        box.appendChild(el('p', 'px-explanation-title', 'Le bon ordre'));
        box.appendChild(answer);
        root.appendChild(box);
        explanation(root, correction);
      },
    };
  }

  // ── Matching: one native select per left item (works with the Android picker) ──
  function matching(root, view) {
    prompt(root, view);
    var table = el('div', 'px-match');
    var selects = view.left.map(function (left) {
      var row = el('label', 'px-match-row');
      row.appendChild(el('span', 'px-match-left', left.text));
      var select = el('select', 'px-select');
      select.dataset.left = left.id;
      var empty = el('option', '', 'Choisir…');
      empty.value = '';
      select.appendChild(empty);
      view.right.forEach(function (right) {
        var option = el('option', '', right.text);
        option.value = right.id;
        select.appendChild(option);
      });
      row.appendChild(select);
      table.appendChild(row);
      return select;
    });
    root.appendChild(table);
    hints(root, view);
    return {
      response: function () {
        var pairs = {};
        for (var i = 0; i < selects.length; i += 1) {
          if (!selects[i].value) return null;
          pairs[selects[i].dataset.left] = selects[i].value;
        }
        return { pairs: pairs };
      },
      reveal: function (correction) {
        var labels = {};
        view.right.forEach(function (right) { labels[right.id] = right.text; });
        selects.forEach(function (select) {
          select.disabled = true;
          var expected = correction.pairs[select.dataset.left];
          var row = select.closest('.px-match-row');
          row.classList.add(select.value === expected ? 'is-right' : 'is-wrong');
          if (select.value !== expected) row.appendChild(el('span', 'px-match-fix', labels[expected]));
        });
        explanation(root, correction);
      },
    };
  }

  // ── Fill the code: inline inputs inside the code ──
  function fillCode(root, view) {
    root.appendChild(el('p', 'px-prompt', view.prompt));
    var pre = el('pre', 'px-code px-code-fill');
    var code = el('code');
    var inputs = [];
    view.parts.forEach(function (part) {
      if (part.blank) {
        var input = el('input', 'px-blank');
        input.type = 'text';
        input.autocomplete = 'off'; input.spellcheck = false;
        input.setAttribute('autocapitalize', 'off');
        input.setAttribute('aria-label', 'Trou ' + part.blank);
        input.size = 6;
        input.addEventListener('input', function () { input.size = Math.max(6, input.value.length + 1); });
        inputs.push(input);
        code.appendChild(input);
      } else {
        code.appendChild(document.createTextNode(part.text));
      }
    });
    pre.appendChild(code);
    root.appendChild(pre);
    hints(root, view);
    return {
      response: function () {
        var values = inputs.map(function (input) { return input.value; });
        return values.some(function (value) { return !value.trim(); }) ? null : { blanks: values };
      },
      reveal: function (correction, result) {
        var marks = result && result.details && result.details.blanks;
        inputs.forEach(function (input, index) {
          input.readOnly = true;
          var right = marks ? marks[index] : false;
          input.classList.add(right ? 'is-right' : 'is-wrong');
          if (!right) {
            input.title = 'Réponse : ' + correction.blanks[index];
            input.insertAdjacentElement('afterend', el('span', 'px-blank-fix', correction.blanks[index]));
          }
        });
        explanation(root, correction);
      },
    };
  }

  function predictOutput(root, view) {
    prompt(root, view);
    var label = el('label', 'px-field');
    label.appendChild(el('span', '', 'Ce que le programme affiche'));
    var area = el('textarea', 'px-output');
    area.rows = 3; area.spellcheck = false;
    area.setAttribute('autocapitalize', 'off');
    label.appendChild(area);
    root.appendChild(label);
    hints(root, view);
    return {
      response: function () { return area.value.trim() ? { output: area.value } : null; },
      reveal: function (correction, result) {
        area.readOnly = true;
        area.classList.add(result && result.isCorrect ? 'is-right' : 'is-wrong');
        var box = el('div', 'px-answer');
        box.appendChild(el('p', 'px-explanation-title', 'Affichage attendu'));
        box.appendChild(codeBlock(correction.output));
        root.appendChild(box);
        explanation(root, correction);
      },
    };
  }

  // ── Find the error: every line is a button ──
  function findError(root, view) {
    root.appendChild(el('p', 'px-prompt', view.prompt));
    var list = el('ol', 'px-lines');
    var chosen = null;
    var buttons = view.code.split('\n').map(function (line, index) {
      var item = el('li');
      var button = el('button', 'px-line');
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.appendChild(el('span', 'px-line-no', String(index + 1)));
      button.appendChild(el('code', '', line || ' '));
      button.addEventListener('click', function () {
        chosen = index + 1;
        buttons.forEach(function (other) { other.setAttribute('aria-pressed', String(other === button)); });
      });
      item.appendChild(button);
      list.appendChild(item);
      return button;
    });
    root.appendChild(list);
    hints(root, view);
    return {
      response: function () { return chosen ? { line: chosen } : null; },
      reveal: function (correction) {
        buttons.forEach(function (button, index) {
          button.disabled = true;
          if (correction.lines.indexOf(index + 1) >= 0) button.classList.add('is-right');
          else if (chosen === index + 1) button.classList.add('is-wrong');
        });
        explanation(root, correction);
      },
    };
  }

  // ── Code challenge (Phase 3C): solved and checked in Code Pratique. Here (Studio preview) it is shown read-only. ──
  function codeChallenge(root, view) {
    root.appendChild(el('p', 'px-prompt', view.statement));
    if (view.starterCode) {
      root.appendChild(el('p', 'px-explanation-title', 'Code de départ'));
      root.appendChild(codeBlock(view.starterCode));
    }
    var table = function (title, cases) {
      root.appendChild(el('p', 'px-explanation-title', title));
      var list = el('ol', 'px-io-cases');
      cases.forEach(function (item) {
        var li = el('li');
        li.appendChild(el('span', '', 'Entrée'));
        li.appendChild(codeBlock(item.input === '' ? '(rien)' : item.input));
        li.appendChild(el('span', '', 'Affichage attendu'));
        li.appendChild(codeBlock(item.output));
        list.appendChild(li);
      });
      root.appendChild(list);
    };
    table('Exemples', view.examples || []);
    var compareLabel = { whitespace: ', espaces libres entre les mots', numeric: ', résultat numérique (texte libre autour, un seul nombre)' }[view.compare] || '';
    if (view.tests) table('Tests (' + view.tests.length + ', ' + (view.timeLimitMs / 1000) + ' s par test' + compareLabel + ')', view.tests);
    hints(root, view);
    root.appendChild(el('p', 'px-explanation', 'Ce défi se résout dans Code Pratique : « Vérifier ma solution » exécute ces tests dans le navigateur.'));
    return {
      response: function () { return null; },
      reveal: function (correction) {
        explanation(root, correction);
        if (correction && correction.referenceCode) root.appendChild(codeBlock(correction.referenceCode));
      },
    };
  }

  var RENDERERS = {
    code_challenge: codeChallenge,
    single_choice: function (root, view) { return choices(root, view, false); },
    multi_choice: function (root, view) { return choices(root, view, true); },
    true_false: trueFalse,
    ordering: ordering,
    reorder_instructions: ordering,
    matching: matching,
    fill_code: fillCode,
    predict_output: predictOutput,
    find_error: findError,
  };

  window.SyntaPractice = {
    render: function (root, activity) {
      root.textContent = '';
      var renderer = RENDERERS[activity.type];
      if (!renderer) {
        root.appendChild(el('p', 'px-error', 'Ce type d’exercice n’est pas encore disponible ici.'));
        return { response: function () { return null; }, reveal: function () {} };
      }
      return renderer(root, activity.content);
    },
    supports: function (type) { return Boolean(RENDERERS[type]); },
  };
})();
