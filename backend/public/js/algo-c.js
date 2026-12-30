// =====================================================
// Algorithme tunisien ⇄ C, both ways, for « Duo » of faculty students. Same tree as algo-python.js, which must be loaded first:
// its algorithm parser and writer are used as they are. Rules: docs/ALGO_PYTHON.md, second table.
//   SyntaAlgo.toC(text, before) / SyntaAlgo.fromC(text) → { ok: true, code } or { ok: false, line, message }
// `before` is the C on screen: its choices that an algorithm cannot say (%.2f, no \n, double, char ch[50]) are kept.
// No DOM here: tests/algo-c.test.js runs this file alone.
// =====================================================
(function (root) {
  'use strict';
  var A = root.SyntaAlgo, core = A.core;
  var fail = core.fail, own = core.own, T = core.T, num = core.num, id = core.id, fn = core.fn, bin = core.bin;
  var same = core.same, each = core.each, shift = core.shift, intValue = core.intValue, lookup = core.lookup, isText = core.isText, plain = core.plain;

  var EMPTY = '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n';
  var FLIP = { '=': '≠', '≠': '=', '<': '≥', '≥': '<', '>': '≤', '≤': '>' };
  var SIGN = { '=': '==', '≠': '!=', '≤': '<=', '≥': '>=', '<': '<', '>': '>' };

  // What C does not have is written above main as a small function, only when the algorithm uses it. Coming back, a function
  // with exactly this text is the predefined one; any change makes it an ordinary function of the student.
  var HELPERS = {
    sous: 'void sous_chaine(char res[], char ch[], int d, int f) {\n    int i = 0, n = strlen(ch);\n    while (d < f && d < n) {\n        res[i] = ch[d];\n        i = i + 1;\n        d = d + 1;\n    }\n    res[i] = \'\\0\';\n}',
    effacer: 'void effacer(char res[], char ch[], int d, int f) {\n    int i, j = 0, n = strlen(ch);\n    for (i = 0; i < n; i++) {\n        if (i < d || i >= f) {\n            res[j] = ch[i];\n            j = j + 1;\n        }\n    }\n    res[j] = \'\\0\';\n}',
    majus: 'void majus(char res[], char ch[]) {\n    int i, n = strlen(ch);\n    for (i = 0; i <= n; i++) {\n        res[i] = toupper(ch[i]);\n    }\n}',
    pos: 'int pos(char ch1[], char ch2[]) {\n    char *p = strstr(ch2, ch1);\n    if (p == NULL) {\n        return -1;\n    }\n    return p - ch2;\n}',
    estnum: 'bool estnum(char ch[]) {\n    int i, n = strlen(ch);\n    for (i = 0; i < n; i++) {\n        if (!isdigit(ch[i])) {\n            return false;\n        }\n    }\n    return n > 0;\n}',
  };
  var HELPER_NAMES = { sous_chaine: 'sous', effacer: 'effacer', majus: 'majus', pos: 'pos', estnum: 'estnum' };

  function typeOf(e, env, modules) { // Majus of one character is one character here
    if (e.k === 'fn' && e.n === 'majus') { var t = typeOf(e.a[0], env, modules); return t && t.k === 'car' ? T.car : T.chaine; }
    return core.typeOf(e, env, modules);
  }
  function walk(node, visit) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(function (x) { walk(x, visit); }); return; }
    visit(node);
    Object.keys(node).forEach(function (key) { if (typeof node[key] === 'object') walk(node[key], visit); });
  }
  function names(node) { var out = {}; walk(node, function (x) { if (x.k === 'id') out[x.n] = true; if (x.k === 'for') out[x.v] = true; }); return out; }
  function base(e) { while (e.k === 'idx') e = e.o; return e.k === 'id' ? e.n : null; }
  function targets(x) { return x.k === 'assign' || x.k === 'read' ? [x.t] : []; }
  /** The opposite condition, as it is taught: non (a et b) → non a ou non b. */
  function negate(e) {
    if (e.k === 'cmp' && e.ops.length === 1) return { k: 'cmp', ops: [FLIP[e.ops[0]]], es: e.es };
    if (e.k === 'and' || e.k === 'or') return { k: e.k === 'and' ? 'or' : 'and', l: negate(e.l), r: negate(e.r) };
    if (e.k === 'not') return plain(e.e);
    if (e.k === 'bool') return { k: 'bool', v: !e.v };
    if (e.k === 'in' && e.set.k === 'interval') return { k: 'or', l: { k: 'cmp', ops: ['<'], es: [e.e, e.set.a] }, r: { k: 'cmp', ops: ['>'], es: [e.e, e.set.b] } };
    return { k: 'not', e: e };
  }

  // ── C: writing ─────────────────────────────────────────────────────────────────────────────────────────────────
  var C_TAKEN = ('auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static ' +
    'struct switch typedef union unsigned void volatile while bool true false NULL main printf scanf puts gets getchar putchar sprintf strlen strcpy strcat strncat strcmp ' +
    'strstr strchr atoi atof sqrt round abs fabs floor pow rand srand time toupper isdigit system free malloc exit y0 y1 yn j0 j1 jn gamma index div remove rename ' +
    'sous_chaine effacer majus pos estnum').split(' ');
  function cName(n) {
    var s = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
    return C_TAKEN.indexOf(s) >= 0 ? s + '_' : s;
  }
  function escaped(v) { // the inside of "…"
    var s = v.replace(/\\[\s\S]|"/g, function (m) { return m === '"' ? '\\"' : /[ntr0abfv\\"']/.test(m[1]) ? m : '\\' + m; });
    return /(?:^|[^\\])(?:\\\\)*\\$/.test(s) ? s + '\\' : s;
  }
  function join(a, b) { return !a || !b ? a || b : a.k === 'entier' && b.k === 'reel' ? b : a.k === 'car' && b.k === 'chaine' ? b : a; }

  /** C needs a type for everything: what the TDO does not say comes from the values given. */
  function infer(program, byName) {
    var main = program.main, scopes = [main].concat(program.modules);
    scopes.forEach(function (s) { s.guess = {}; });
    for (var pass = 0; pass < 4; pass++) scopes.forEach(function (s) {
      var env = { vars: s.vars, up: s === main ? null : { vars: main.vars } };
      function learn(n, t) {
        var home = own(s.vars, n) ? s : own(main.vars, n) ? main : s;
        if (!t || t.k === 'tab' || s.params.some(function (x) { return x.n === n; }) || (own(home.vars, n) && !own(home.guess, n))) return;
        home.guess[n] = true; home.vars[n] = join(home.vars[n], t);
      }
      each(s.body, function (x) {
        if (x.k === 'assign' && x.t.k === 'id') learn(x.t.n, typeOf(x.e, env, byName));
        if (x.k === 'for') learn(x.v, T.entier);
        if (x.k === 'return' && (!s.ret || s.guessRet)) { s.guessRet = true; s.ret = join(s.ret, typeOf(x.e, env, byName)); }
      });
      walk(s.body, function (x) {
        if (x.k !== 'call' || !own(byName, x.n)) return;
        byName[x.n].params.forEach(function (param, i) {
          if (param.type && !param.guess) return;
          var t = join(param.type, typeOf(x.a[i], env, byName));
          if (t) { param.guess = true; param.type = byName[x.n].vars[param.n] = t; }
        });
      });
    });
  }

  function toCCode(program, before) {
    var main = program.main, byName = {}, uses = {}, helpers = {}, line = 1, scope, env, pending;
    program.modules.forEach(function (m) { byName[m.name] = m; });
    if (!main.body.length && !program.modules.length && !Object.keys(main.vars).length) return EMPTY;
    infer(program, byName);

    // The student's own choices in the C on screen.
    before = String(before || '');
    var REAL = /\bdouble\b/.test(before) && !/\bfloat\b/.test(before) ? 'double' : 'float', formats = {}, sizes = {}, found;
    var key = function (f) { return f.replace(/%[-+ #0]*\d*(?:\.\d+)?l*([a-zA-Z])/g, function (_, c) { return '%' + (c === 'i' ? 'd' : c); }).replace(/\\n$/, ''); };
    for (var re = /\bprintf\s*\(\s*"((?:\\.|[^"\\\n])*)"/g; (found = re.exec(before));) { var kf = key(found[1]); formats[kf] = !own(formats, kf) || formats[kf] === found[1] ? found[1] : null; }
    for (re = /\bchar\s([^;(){}]*)/g; (found = re.exec(before));) found[1].replace(/(\w+)\s*\[\s*(\w+)\s*\](?!\s*\[)/g, function (_, n, size) { sizes[n] = /^\d+$/.test(size) || main.consts.some(function (c) { return cName(c.n) === size; }) ? size : 100; });

    function type(e) { return typeOf(e, env, byName); }
    function known(n) { return lookup(env, n) || fail(line, 'Donne le type de « ' + n + ' » dans le TDO, par exemple  ' + n + ' : entier'); }
    function pointer(n) { var p = scope.params.filter(function (x) { return x.n === n; })[0]; return Boolean(p && p.ref && !(p.type && (p.type.k === 'tab' || p.type.k === 'chaine'))); }
    function helper(n) { helpers[n] = uses.string = true; if (n === 'majus' || n === 'estnum') uses.ctype = true; if (n === 'estnum') uses.stdbool = true; return n === 'sous' ? 'sous_chaine' : n; }

    function ex(e, min) { var out = raw(e); return e.paren || out[1] < (min || 0) ? '(' + out[0] + ')' : out[0]; }
    function top(e) { return ex(plain(e)); }
    function number(e, min) {
      var t = type(e);
      if (isText(t)) fail(line, 'On ne calcule pas avec un texte : utilise Valeur(…) ou Ord(…).');
      if (t && t.k === 'tab') fail(line, 'Un tableau s’utilise case par case, par exemple T[i].');
      return ex(e, min);
    }
    function whole(e, min) { var t = type(e); if (t && t.k === 'reel') fail(line, 'div et mod s’utilisent avec des entiers.'); return number(e, min); }
    function text(e) { // an existing text: a variable or a literal
      if (e.k === 'str') return ex(plain(e));
      var t = type(e);
      if (e.k === 'id' && !t) known(e.n);
      if (t && t.k === 'chaine' && (e.k === 'id' || e.k === 'idx')) return top(e);
      if (t && t.k === 'chaine') fail(line, 'En C, garde d’abord ce texte dans une variable, par exemple  ch ← ' + (e.k === 'fn' ? core.FN[e.n][0] + '(…)' : 'ch1 + ch2'));
      return fail(line, t && t.k === 'car' ? 'Ici il faut une chaîne, pas un seul caractère.' : 'Ici il faut une chaîne.');
    }
    function character(e, min) {
      if (e.k === 'str') {
        var v = e.v;
        if (!/^(?:\\.|[^\\]|\\)$/u.test(v)) fail(line, '« "' + v + '" » n’est pas un seul caractère.');
        if (/[^\x00-\x7f]/.test(v)) fail(line, 'En C, un caractère accentué ne tient pas dans un char.');
        return '\'' + (v === '\'' || v === '\\' ? '\\' + v : v) + '\'';
      }
      var t = type(e);
      if (e.k === 'id' && !t) known(e.n);
      if (!t || t.k !== 'car') fail(line, t && t.k === 'chaine' ? 'Ici il faut un seul caractère, pas une chaîne. Par exemple ch[0].' : 'Ici il faut un caractère.');
      return ex(e, min);
    }
    function pair(a, op, b) {
      var ta = a.k === 'str' ? null : type(a), tb = b.k === 'str' ? null : type(b), level = op === '=' || op === '≠' ? 3 : 4;
      if ((ta && ta.k === 'car') || (tb && tb.k === 'car')) return [character(a, 5) + ' ' + SIGN[op] + ' ' + character(b, 5), level];
      if (a.k === 'str' || b.k === 'str' || isText(ta) || isText(tb)) { uses.string = true; return ['strcmp(' + text(a) + ', ' + text(b) + ') ' + SIGN[op] + ' 0', level]; }
      return [number(a, 5) + ' ' + SIGN[op] + ' ' + number(b, 5), level];
    }
    function side(e) { return ex(e, 3); } // && and || are never mixed without parentheses
    function all(list) { return list.length === 1 ? list[0] : [list.map(function (x) { return x[0]; }).join(' && '), 2]; }

    function raw(e) { // [text, level]: 1 ||, 2 &&, 3 ==, 4 <, 5 +, 6 *, 7 unary, 9 value
      var a = e.a, t;
      switch (e.k) {
        case 'num': return [e.v, 9];
        case 'str': return ['"' + escaped(e.v) + '"', 9];
        case 'bool': uses.stdbool = true; return [e.v ? 'true' : 'false', 9];
        case 'id': known(e.n); return pointer(e.n) ? ['*' + cName(e.n), 7] : [cName(e.n), 9];
        case 'idx':
          t = type(e.o);
          if (e.o.k === 'id') known(e.o.n);
          if (!t || (t.k !== 'tab' && t.k !== 'chaine')) fail(line, '« ' + (base(e) || '') + ' » n’est pas un tableau.');
          return [ex(e.o, 9) + '[' + number(plain(e.i)) + ']', 9];
        case 'neg': var inner = number(e.e, 7); return ['-' + (inner[0] === '-' ? '(' + inner + ')' : inner), 7];
        case 'not': inner = raw(plain(e.e)); return ['!' + (inner[1] < 7 ? '(' + inner[0] + ')' : inner[0]), 7];
        case 'and': return [ex(e.l, e.l.k === 'and' ? 2 : 3) + ' && ' + side(e.r), 2];
        case 'or': return [ex(e.l, e.l.k === 'or' ? 1 : 3) + ' || ' + side(e.r), 1];
        case 'cmp': return all(e.ops.map(function (op, i) { return pair(e.es[i], op, e.es[i + 1]); }));
        case 'in':
          if (e.set.k === 'interval') return all([pair(e.set.a, '≤', e.e), pair(e.e, '≤', e.set.b)]);
          if (e.set.k === 'list') { var some = e.set.items.map(function (x) { return pair(e.e, '=', x); }); return some.length === 1 ? some[0] : [some.map(function (x) { return x[0]; }).join(' || '), 1]; }
          t = type(e.set);
          if (!t || t.k !== 'chaine') fail(line, 'Pour chercher dans un tableau en C, écris une boucle.');
          uses.string = true;
          return [(type(e.e) || {}).k === 'car' ? 'strchr(' + text(e.set) + ', ' + character(e.e) + ') != NULL' : 'strstr(' + text(e.set) + ', ' + text(e.e) + ') != NULL', 3];
        case 'bin':
          if (e.op === 'div' || e.op === 'mod') return [whole(e.l, 6) + (e.op === 'div' ? ' / ' : ' % ') + whole(e.r, 7), 6];
          if (e.op === '/') return [((type(e.l) || {}).k !== 'reel' && (type(e.r) || {}).k !== 'reel' ? '(' + REAL + ') ' + number(e.l, 7) : number(e.l, 6)) + ' / ' + number(e.r, 7), 6];
          if (e.op === '+' && isText(type(e))) fail(line, 'En C, garde d’abord ce texte dans une variable, par exemple  ch ← ch1 + ch2');
          return e.op === '*' ? [number(e.l, 6) + ' * ' + number(e.r, 7), 6] : [number(e.l, 5) + ' ' + e.op + ' ' + number(e.r, 6), 5];
        case 'call': return [cName(e.n) + '(' + args(byName[e.n], a) + ')', 9];
        case 'fn':
          t = type(a[0]);
          switch (e.n) {
            case 'long': uses.string = true; return ['(int) strlen(' + text(a[0]) + ')', 7]; // strlen alone is unsigned
            case 'pos': return [helper('pos') + '(' + text(a[0]) + ', ' + text(a[1]) + ')', 9];
            case 'majus': if (t && t.k === 'car') { uses.ctype = true; return ['toupper(' + character(plain(a[0])) + ')', 9]; } return [text(e), 9];
            case 'estnum': if (t && t.k === 'car') { uses.ctype = true; return ['isdigit(' + character(plain(a[0])) + ') != 0', 3]; } return [helper('estnum') + '(' + text(a[0]) + ')', 9];
            case 'valeur':
              if (t && t.k === 'car') return [character(a[0], 5) + ' - \'0\'', 5];
              uses.stdlib = true; return [(e.to === 'reel' ? 'atof(' : 'atoi(') + text(a[0]) + ')', 9];
            case 'ord': return ['(int) ' + character(a[0], 7), 7];
            case 'chr': return ['(char) ' + number(a[0], 7), 7];
            case 'ent': return ['(int) ' + number(a[0], 7), 7];
            case 'arrondi': uses.math = true; return ['(int) round(' + number(plain(a[0])) + ')', 7];
            case 'abs': if (t && t.k === 'reel') { uses.math = true; return ['fabs(' + number(plain(a[0])) + ')', 9]; } uses.stdlib = true; return ['abs(' + number(plain(a[0])) + ')', 9];
            case 'racine': uses.math = true; return ['sqrt(' + number(plain(a[0])) + ')', 9];
            case 'alea':
              uses.stdlib = uses.time = true;
              var from = intValue(a[0]), to = intValue(a[1]);
              var span = 'rand() % ' + (from !== null && to !== null && to >= from ? to - from + 1 : from === 1 ? whole(a[1], 7) : from !== null ? whole(shift(a[1], 1 - from), 7) : '(' + whole(a[1], 5) + ' - ' + whole(a[0], 6) + ' + 1)');
              return from === 0 ? [span, 6] : from < 0 && from !== null ? [span + ' - ' + -from, 5] : [span + ' + ' + whole(a[0], 6), 5];
          }
          return [text(e), 9]; // Sous_chaine, Effacer, Convch: only as « ch ← … »
      }
      return fail(line, 'Cette valeur n’a pas d’équivalent en C.');
    }
    function address(e) { return e.k === 'id' && pointer(e.n) ? cName(e.n) : '&' + ex(e, 7); }
    function args(m, list) { return list.map(function (e, i) { return convert(e, m.params[i].type, m.params[i].ref); }).join(', '); }
    function convert(e, t, ref) { // a value given to something of type t
      e = plain(e);
      var mine = type(e);
      if (e.k === 'id' && !mine) known(e.n);
      if (t && t.k === 'tab') return mine && mine.k === 'tab' ? ex(e) : fail(line, 'Ici il faut un tableau entier.');
      if (t && t.k === 'chaine') return text(e);
      if (ref) { if (t && mine && t.k !== mine.k) fail(line, 'Un paramètre @ et sa variable doivent avoir le même type.'); return address(e); }
      if (t && t.k === 'car') return character(e);
      return number(e);
    }

    // ── Statements ──
    function scopeCode(s, shared) {
      var out = [], tmp = null, params = s.params.map(function (x) { return x.n; });
      scope = s; env = { vars: s.vars, up: s === main ? null : { vars: main.vars } };
      function put(d, t) { out.push('    '.repeat(d) + t); }
      function body(list, d) {
        list.forEach(function (x, i) {
          for (var next = i + 1; next < list.length && list[next].k === 'comment';) next++;
          stmt(x, d, list[next]);
        });
      }
      function assignText(t, e, d) {
        var to = ex(t);
        uses.string = true;
        if (e.k === 'fn' && (e.n === 'sous' || e.n === 'effacer')) return put(d, helper(e.n) + '(' + to + ', ' + text(e.a[0]) + ', ' + whole(plain(e.a[1])) + ', ' + whole(plain(e.a[2])) + ');');
        if (e.k === 'fn' && e.n === 'majus' && (type(e) || {}).k !== 'car') return put(d, helper('majus') + '(' + to + ', ' + text(e.a[0]) + ');');
        var parts = [];
        (function flat(x) { if (x.k === 'bin' && x.op === '+' && isText(type(x))) { flat(x.l); flat(x.r); } else parts.push(plain(x)); })(e);
        var asFormat = parts.some(function (x) { return x.k === 'fn'; }), first = same(parts[0], t), mine = base(t);
        if ((asFormat && first && parts.length > 1) || parts.slice(1).some(function (x) { return own(names(x), mine); }) || (!first && parts[0].k === 'idx' && own(names(parts[0]), mine))) {
          if (!tmp) for (tmp = 'aux'; own(s.vars, tmp) || own(main.vars, tmp) || params.indexOf(tmp) >= 0;) tmp += '_';
          put(d, 'strcpy(' + tmp + ', ' + to + ');');
          s.vars[tmp] = T.chaine;
          parts = parts.map(function change(x) { return same(x, t) ? id(tmp) : x.k === 'idx' && same(x.o, t) ? { k: 'idx', o: id(tmp), i: x.i } : x; });
          first = false;
        }
        if (asFormat) {
          var f = '', values = [];
          parts.forEach(function (x) { if (x.k === 'str') f += escaped(x.v).replace(/%/g, '%%'); else { var p = shown(x.k === 'fn' && x.n === 'convch' ? x.a[0] : x); f += p[0]; values.push(p[1]); } });
          return put(d, 'sprintf(' + [to, '"' + f + '"'].concat(values).join(', ') + ');');
        }
        parts.forEach(function (x, i) {
          if (i === 0 && first) return parts.length === 1 ? put(d, 'strcpy(' + to + ', ' + to + ');') : undefined;
          var one = x.k !== 'str' && (type(x) || {}).k === 'car';
          if (one && i === 0) put(d, 'strcpy(' + to + ', "");');
          put(d, one ? 'strncat(' + to + ', ' + address(x) + ', 1);' : (i ? 'strcat(' : 'strcpy(') + to + ', ' + text(x) + ');');
        });
      }
      function shown(e) { // [format, value] for printf
        e = plain(e);
        var t = type(e);
        if (e.k === 'id' && !t) known(e.n);
        if (!t) fail(line, 'Je ne connais pas le type de cette valeur : mets-la d’abord dans une variable du TDO.');
        if (t.k === 'tab') fail(line, 'Un tableau s’affiche case par case, dans une boucle Pour.');
        return t.k === 'chaine' ? ['%s', text(e)] : t.k === 'car' ? ['%c', character(e)] : [t.k === 'reel' ? '%f' : '%d', ex(e)];
      }
      function write(x, d, next) {
        var f = '', values = [], glued = true;
        x.a.forEach(function (e) {
          if (e.k === 'str') { f += escaped(e.v).replace(/%/g, '%%'); glued = true; return; }
          var p = shown(e);
          f += (glued ? '' : ' ') + p[0]; values.push(p[1]); glued = false;
        });
        // « Écrire("n = ") » then « Lire(n) », or a text that ends with a space: what follows stays on the same line.
        var kept = own(formats, f) && formats[f];
        put(d, 'printf(' + ['"' + (kept || f + (/[ ]$/.test(f) || (f && next && next.k === 'read') ? '' : '\\n')) + '"'].concat(values).join(', ') + ');');
      }
      function stmt(x, d, next) {
        line = x.line || line;
        var t, v, lines;
        switch (x.k) {
          case 'comment': return put(d, ('// ' + x.v).trimEnd());
          case 'assign':
            t = type(x.t);
            if (x.t.k === 'id') known(x.t.n);
            if (t && t.k === 'tab') fail(line, 'En C, un tableau se copie case par case, dans une boucle Pour.');
            if (t && t.k === 'chaine') return assignText(x.t, plain(x.e), d);
            v = plain(x.e);
            return put(d, ex(x.t) + ' = ' + (t && t.k === 'car' ? character(v) : v.k === 'fn' && v.n === 'long' ? number(v).replace('(int) ', '') : number(v)) + ';');
          case 'read':
            if (x.type === 'chaine') return put(d, 'scanf(" %[^\\n]", ' + ex(x.t) + ');'); // the whole line, spaces included
            return put(d, 'scanf("' + (x.type === 'reel' ? REAL === 'double' ? '%lf' : '%f' : x.type === 'car' ? ' %c' : '%d') + '", ' + address(x.t) + ');');
          case 'write': return write(x, d, next);
          case 'return':
            if (s.ret && (s.ret.k === 'chaine' || s.ret.k === 'tab')) fail(line, 'En C, une fonction ne retourne pas ' + (s.ret.k === 'tab' ? 'un tableau' : 'un texte') + ' : utilise une procédure avec un paramètre @.');
            return put(d, 'return ' + convert(x.e, s.ret) + ';');
          case 'call': return put(d, cName(x.n) + '(' + args(byName[x.n], x.a) + ');');
          case 'if':
            x.branches.forEach(function (b, i) { put(d, (i ? '} else if (' : 'if (') + top(b.c) + ') {'); body(b.b, d + 1); });
            if (x.other) { put(d, '} else {'); body(x.other, d + 1); }
            return put(d, '}');
          case 'for':
            v = ex(id(x.v));
            var up = x.step > 0, less = up && x.to.k === 'bin' && x.to.op === '-' && x.to.r.k === 'num' && x.to.r.v === '1', stop = plain(less ? x.to.l : x.to);
            var end = less && stop.k === 'fn' && stop.n === 'long' ? number(stop).replace('(int) ', '') : number(stop, 5);
            put(d, 'for (' + v + ' = ' + number(plain(x.from)) + '; ' + v + (up ? less ? ' < ' : ' <= ' : ' >= ') + end + '; ' +
              (Math.abs(x.step) === 1 && v[0] !== '*' ? v + (up ? '++' : '--') : v + ' = ' + v + (up ? ' + ' : ' - ') + Math.abs(x.step)) + ') {');
            body(x.b, d + 1); return put(d, '}');
          case 'while': put(d, 'while (' + top(x.c) + ') {'); body(x.b, d + 1); return put(d, '}');
          case 'repeat': put(d, 'do {'); body(x.b, d + 1); line = x.line; return put(d, '} while (' + top(negate(plain(x.c))) + ');');
          case 'case':
            t = type(x.e);
            var direct = t && (t.k === 'entier' || t.k === 'car') && x.cases.every(function (c) {
              return c.labels.every(function (l) { return l.v && (l.v.k !== 'id' || main.consts.some(function (k) { return k.n === l.v.n; })); });
            });
            if (!direct || !x.cases.length) { // intervals: a chain of if
              if (!x.cases.length) return body(x.other || [], d);
              x.cases.forEach(function (c, i) {
                var tests = c.labels.map(function (l) { return l.v ? pair(x.e, '=', l.v) : all([pair(l.a, '≤', x.e), pair(x.e, '≤', l.b)]); });
                line = x.line;
                put(d, (i ? '} else if (' : 'if (') + tests.map(function (y) { return tests.length > 1 && y[1] < 3 ? '(' + y[0] + ')' : y[0]; }).join(' || ') + ') {');
                body(c.b, d + 1);
              });
              if (x.other) { put(d, '} else {'); body(x.other, d + 1); }
              return put(d, '}');
            }
            put(d, 'switch (' + top(x.e) + ') {');
            lines = function (list) { body(list, d + 2); if (!list.length || list[list.length - 1].k !== 'return') put(d + 2, 'break;'); };
            x.cases.forEach(function (c) { c.labels.forEach(function (l) { put(d + 1, 'case ' + convert(l.v, t) + ':'); }); lines(c.b); });
            if (x.other) { put(d + 1, 'default:'); lines(x.other); }
            return put(d, '}');
        }
      }

      // A tableau whose size is read by the program is declared as soon as that size is known.
      var ready = {}, late = [];
      main.consts.concat(s.consts).forEach(function (c) { ready[c.n] = true; });
      params.forEach(function (n) { ready[n] = true; });
      var mineToo = Object.keys(s.vars).filter(function (n) { return params.indexOf(n) < 0 && !own(shared, n) && !s.consts.some(function (c) { return c.n === n; }); });
      pending = mineToo.filter(function (n) { return s.vars[n].k === 'tab' && !Object.keys(names(s.vars[n].size)).every(function (x) { return ready[x]; }); });
      mineToo = mineToo.filter(function (n) { return pending.indexOf(n) < 0; });
      s.body.forEach(function (x, i) {
        var used = names(x);
        for (var next = i + 1; next < s.body.length && s.body[next].k === 'comment';) next++;
        pending.forEach(function (n) { if (own(used, n)) fail(x.line, 'Donne d’abord une valeur à la taille de « ' + n + ' », avant d’utiliser le tableau.'); });
        stmt(x, 1, s.body[next]);
        each([x], function (y) { targets(y).concat(y.out || []).forEach(function (t) { if (t.k === 'id') ready[t.n] = true; }); });
        pending = pending.filter(function (n) {
          if (!Object.keys(names(s.vars[n].size)).every(function (y) { return ready[y]; })) return true;
          put(1, array(n, s.vars[n]) + ';'); return false;
        });
      });
      late = declare(s, mineToo.concat(tmp ? [tmp] : []));
      s.consts.slice().reverse().forEach(function (c) { if (s !== main) late.unshift('const ' + (c.e.k === 'str' ? 'char ' + cName(c.n) + '[]' : cType(typeOf(c.e, env, byName) || T.entier) + ' ' + cName(c.n)) + ' = ' + top(c.e) + ';'); });
      if (s === main && uses.time) out.unshift('    srand(time(NULL));');
      return late.map(function (l) { return '    ' + l; }).concat(late.length && out.length ? [''] : [], out);
    }
    function cType(t) { if (t.k === 'bool') uses.stdbool = true; return { entier: 'int', reel: REAL, bool: 'bool', car: 'char', chaine: 'char' }[t.k]; }
    function array(n, t) { return cType(t.of) + ' ' + cName(n) + '[' + number(plain(t.size)) + ']' + (t.of.k === 'chaine' ? '[100]' : ''); }
    function declare(s, list) { // always in this order, so both sides stay the same
      var out = [], groups = {}, order = ['entier', 'reel', 'car', 'bool', 'chaine', 'tab'];
      list.slice().sort(function (a, b) { return order.indexOf(s.vars[a].k) - order.indexOf(s.vars[b].k); }).forEach(function (n) {
        var t = s.vars[n];
        if (t.k === 'tab') { out.push(array(n, t) + ';'); return; }
        var word = cType(t) + (t.k === 'chaine' ? '[' : ''), c = cName(n) + (t.k === 'chaine' ? '[' + (own(sizes, cName(n)) ? sizes[cName(n)] : 100) + ']' : '');
        if (groups[word]) groups[word].push(c); else { groups[word] = [c]; out.push(word); }
      });
      return out.map(function (l) { return own(groups, l) ? l.replace('[', '') + ' ' + groups[l].join(', ') + ';' : l; });
    }

    // Variables of the main algorithm used inside a module are global in C.
    var shared = {};
    program.modules.forEach(function (m) {
      Object.keys(names(m.body)).forEach(function (n) { if (!own(m.vars, n) && own(main.vars, n) && !main.consts.some(function (c) { return c.n === n; })) shared[n] = true; });
    });
    var known0 = {}; main.consts.forEach(function (c) { known0[c.n] = shared[c.n] = true; });
    var code = [], heads = [], defined = {}, early = {};
    program.modules.forEach(function (m) {
      line = m.line;
      m.params.forEach(function (x) { if (!x.type) fail(m.line, 'Donne le type du paramètre « ' + x.n + ' », par exemple  ' + m.name + '(' + x.n + ' : entier)'); });
      if (m.isFn && !m.ret) fail(m.line, 'Donne le type du résultat : Fonction ' + m.name + '(…) : entier');
      if (m.isFn && (m.ret.k === 'chaine' || m.ret.k === 'tab')) fail(m.line, 'En C, une fonction ne retourne pas ' + (m.ret.k === 'tab' ? 'un tableau' : 'un texte') + ' : utilise une procédure avec un paramètre @.');
      walk(m.body, function (x) { if (x.k === 'call' && x.n !== m.name && !defined[x.n]) early[x.n] = true; });
      defined[m.name] = true;
      var lines = scopeCode(m, {});
      heads.push([m.name, (m.isFn ? cType(m.ret) : 'void') + ' ' + cName(m.name) + '(' + m.params.map(function (x) {
        var t = x.type;
        return t.k === 'tab' ? cType(t.of) + ' ' + cName(x.n) + '[]' + (t.of.k === 'chaine' ? '[100]' : '') : cType(t) + ' ' + (t.k === 'chaine' ? cName(x.n) + '[]' : (x.ref ? '*' : '') + cName(x.n));
      }).join(', ') + ')']);
      code.push(heads[heads.length - 1][1] + ' {', lines.join('\n'), '}', '');
    });
    var mainLines = scopeCode(main, shared), head = [];
    line = 1; scope = main; env = { vars: main.vars, up: null };
    var globals = Object.keys(shared).filter(function (n) { return !known0[n]; });
    globals.forEach(function (n) { var t = main.vars[n]; if (t.k === 'tab' && !Object.keys(names(t.size)).every(function (x) { return known0[x]; })) fail(1, 'La taille de « ' + n + ' » doit être une constante, car un module l’utilise.'); });
    globals = declare(main, globals);
    var defines = main.consts.map(function (c) { line = c.line; var v = raw(plain(c.e)); return '#define ' + cName(c.n) + ' ' + (v[1] < 9 ? '(' + v[0] + ')' : v[0]); });
    var helped = Object.keys(HELPERS).filter(function (n) { return helpers[n]; });
    head.push('#include <stdio.h>');
    [['stdlib', 'stdlib.h'], ['string', 'string.h'], ['ctype', 'ctype.h'], ['math', 'math.h'], ['time', 'time.h'], ['stdbool', 'stdbool.h']].forEach(function (x) { if (uses[x[0]]) head.push('#include <' + x[1] + '>'); });
    [defines, globals, heads.filter(function (h) { return early[h[0]]; }).map(function (h) { return h[1] + ';'; })].forEach(function (list) { if (list.length) head = head.concat('', list); });
    head.push('');
    helped.forEach(function (n) { head.push(HELPERS[n], ''); });
    return head.concat(code, 'int main() {', mainLines.length ? mainLines : ['    '], '    return 0;', '}', '').join('\n');
  }

  // ── C: words ───────────────────────────────────────────────────────────────────────────────────────────────────
  function lexC(text) {
    var out = [], notes = [], i = 0, line = 1, depth = 0, m;
    function push(t, v) { out.push({ t: t, v: v, line: line }); }
    function flush() { out = out.concat(notes); notes = []; }
    while (i < text.length) {
      var rest = text.slice(i, i + 4000), c = text[i];
      if (c === '\n') { line++; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (rest.startsWith('//')) { m = /^\/\/[^\n]*/.exec(rest); notes.push({ t: 'com', v: m[0].replace(/^\/+\s?/, '').trimEnd(), line: line }); i += m[0].length; }
      else if (rest.startsWith('/*')) {
        var close = text.indexOf('*/', i + 2);
        if (close < 0) fail(line, 'Il manque « */ » pour fermer le commentaire.');
        text.slice(i + 2, close).split('\n').forEach(function (l, n) { l = l.replace(/^\s*\*?\s?/, '').trimEnd(); if (l) notes.push({ t: 'com', v: l, line: line + n }); });
        line += text.slice(i, close).split('\n').length - 1; i = close + 2;
      } else if (c === '#') {
        m = /^#[^\n]*/.exec(rest); i += m[0].length;
        var d = /^#\s*define\s+(\w+)(\(?)\s*(.*?)\s*(?:\/\/.*|\/\*.*)?$/.exec(m[0]);
        if (d && d[2] !== '(' && d[3]) { flush(); out.push({ t: 'def', v: d[1], line: line, value: d[3] }); }
        else if (!/^#\s*include\s*(?:<[^>]+>|"[^"]+")\s*(?:\/.*)?$/.test(m[0])) fail(line, /^#\s*i/.test(m[0]) ? 'Écris cette ligne comme ceci : #include <stdio.h>' : 'Cette ligne # n’a pas d’équivalent en algorithme.');
        continue;
      } else {
        if (depth === 0 && out.length && /^[;{}:]$/.test(out[out.length - 1].v) && out[out.length - 1].t === 'op') flush();
        if (!out.length) flush();
        if (c === '"') {
          m = /^"((?:\\.|[^"\\\n])*)"/.exec(rest);
          if (!m) fail(line, 'Il manque le guillemet " à la fin du texte.');
          push('str', m[1].replace(/\\(["'])/g, '$1'));
        } else if (c === '\'') {
          m = /^'(\\.|[^'\\\n])'/u.exec(rest);
          if (!m) fail(line, 'Un caractère s’écrit entre deux apostrophes, comme \'a\'. Un texte s’écrit entre guillemets.');
          push('chr', m[1].replace(/\\(["'])/g, '$1'));
        } else if ((m = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[flu]*/i.exec(rest))) {
          var v = m[0].replace(/[flu]+$/i, '');
          push('num', /e/i.test(v) ? String(Number(v)) + (/[.e]/.test(String(Number(v))) ? '' : '.0') : v.replace(/\.$/, '.0').replace(/^\./, '0.'));
        } else if ((m = /^[A-Za-z_]\w*/.exec(rest))) push('id', m[0]);
        else {
          m = /^(?:<<=|>>=|\.\.\.|->|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||[+\-*/%&|^]=|[+\-*/%=<>!&|^~?:;,.()[\]{}])/.exec(rest);
          if (!m) fail(line, 'Je ne comprends pas le signe « ' + String.fromCodePoint(text.codePointAt(i)) + ' » en C.');
          push('op', m[0]);
          if (m[0] === '(') depth++; else if (m[0] === ')') depth = Math.max(0, depth - 1);
        }
        i += m[0].length;
      }
    }
    flush();
    push('eof', '');
    return out;
  }
  function bare(toks) { return toks.filter(function (t) { return t.t !== 'com'; }).map(function (t) { return t.v; }).join(' '); }

  // ── C: grammar ─────────────────────────────────────────────────────────────────────────────────────────────────
  var BASE = { int: 'entier', long: 'entier', short: 'entier', unsigned: 'entier', signed: 'entier', float: 'reel', double: 'reel', char: 'car', bool: 'bool', _Bool: 'bool', void: 'void', const: '' };
  var NO_WORD = /^(?:struct|typedef|enum|union|FILE|static|extern|goto|continue|sizeof|malloc|calloc|realloc|free)$/;
  function noWord(t) {
    fail(t.line, /^(struct|typedef|union|enum)$/.test(t.v) ? 'Les enregistrements (« ' + t.v + ' ») ne sont pas encore traduits. Le programme C fonctionne quand même.' :
      /^(malloc|calloc|realloc|free|sizeof)$/.test(t.v) ? 'Les pointeurs et « ' + t.v + ' » ne sont pas encore traduits. Le programme C fonctionne quand même.' : '« ' + t.v + ' » n’a pas d’équivalent en algorithme.');
  }

  function parseC(text) {
    var toks = lexC(text), p = 0, notes = [], helped = {};
    var main = { vars: {}, consts: [], params: [], body: [] }, program = { main: main, modules: [] }, byName = {}, cur = main, hasMain = false;

    function peek(n) { return toks[Math.min(p + (n || 0), toks.length - 1)]; }
    function is(v, n) { var t = peek(n); return (t.t === 'op' || t.t === 'id') && t.v === v; }
    function take(v) { if (!is(v)) return false; p++; return true; }
    function shown() { var t = peek(); return t.t === 'eof' ? 'la fin du programme' : '« ' + (t.t === 'str' ? '"' + t.v + '"' : t.t === 'chr' ? '\'' + t.v + '\'' : t.v) + ' »'; }
    function need(v) {
      if (take(v)) return;
      if (v === ';') fail(toks[Math.max(0, p - 1)].line, 'Il manque un point-virgule « ; » à la fin de cette ligne.');
      if (v === '}') fail(peek().line, 'Il manque une accolade « } ».');
      fail(peek().line, is('=') && v === ')' ? 'Pour comparer, écris « == ».' : 'Il manque « ' + v + ' » avant ' + shown() + '.');
    }
    function name() { var t = peek(); if (t.t !== 'id' || own(BASE, t.v)) fail(t.line, 'Il manque un nom avant ' + shown() + '.'); if (NO_WORD.test(t.v)) noWord(t); p++; return t.v; }
    function env() { return { vars: cur.vars, up: cur === main ? null : { vars: main.vars } }; }
    function type(e) { return typeOf(e, env(), byName) || {}; }
    function here() { return peek().line; }

    // ── Expressions ── Nodes of C only (addr, conv, strcmp, find, rand, null) never leave the parser: see clean().
    function val(e, line) {
      if (e.k === 'addr' || e.k === 'null') fail(line, 'Les pointeurs ne sont pas encore traduits, sauf pour un paramètre (int *x). Le programme C fonctionne quand même.');
      if (e.k === 'strcmp') fail(line, 'Compare le résultat de strcmp à 0 : strcmp(ch1, ch2) == 0');
      if (e.k === 'find') fail(line, 'Compare ce résultat à NULL : strstr(ch, "a") != NULL');
      if (e.k === 'rand') fail(line, 'Écris rand() % n pour le traduire.');
      if (e.k === 'getchar') fail(line, 'Mets getchar() seul : c = getchar();');
      return e;
    }
    function clean(e) {
      if (!e || typeof e !== 'object') return e;
      if (Array.isArray(e)) return e.map(clean);
      if (e.k === 'conv') return clean(e.a);
      var out = {};
      Object.keys(e).forEach(function (key) { out[key] = key !== 'fresh' && typeof e[key] === 'object' ? clean(e[key]) : e[key]; });
      return out;
    }
    function truth(e, line) {
      if (e.k === 'strcmp') return { k: 'cmp', ops: ['≠'], es: e.es };
      if (e.k === 'find') return e.in;
      val(e, line);
      if (e.k === 'num') return { k: 'bool', v: Number(e.v) !== 0 };
      var t = type(e).k;
      if (t === 'bool') return e;
      if (t !== 'entier' && t !== 'reel') fail(line, 'Cette condition n’a pas d’équivalent : écris une comparaison.');
      return { k: 'cmp', ops: ['≠'], es: [e, num(0)] };
    }
    function figure(e, line) { // a number, for a calculation
      val(e, line);
      var t = type(e).k;
      if (t === 'car') return fn('ord', [e]);
      if (t === 'entier' || t === 'reel') return e;
      return fail(line, t === 'bool' ? 'On ne calcule pas avec une condition : utilise un « if ».' : 'On ne calcule pas avec un ' + (t === 'tab' ? 'tableau' : 'texte') + '.');
    }
    function arith(op, l, r, line) {
      if (op === '%' && l.k === 'rand') return Object.assign(fn('alea', [num(0), shift(plain(figure(r, line)), -1)]), { fresh: true });
      if (op === '+' && r.fresh && !l.fresh) { var swap = l; l = r; r = swap; }
      if ((op === '+' || op === '-') && l.fresh) {
        var by = plain(figure(op === '-' ? { k: 'neg', e: r } : r, line)), up = l.a[1], a = intValue(by), b = intValue(up);
        return fn('alea', [a === null ? by : shift(num(0), a), a !== null ? shift(up, a) : b === null && up.k === 'bin' && up.op === '-' && same(up.r, by) ? up.l : bin('+', up, by)]);
      }
      if (op === '-' && r.k === 'str' && r.chr && r.v === '0' && type(l).k === 'car') return Object.assign(fn('valeur', [l]), { to: 'entier' });
      l = figure(l, line); r = figure(r, line);
      var real = type(l).k === 'reel' || type(r).k === 'reel';
      if (op === '%' && real) fail(line, '« % » s’utilise avec des entiers.');
      return bin(op === '%' ? 'mod' : op === '/' && !real ? 'div' : op, l, r);
    }
    function compare(op, l, r, line) {
      if (r.k === 'null' && l.k === 'find') return op === '≠' ? l.in : { k: 'not', e: l.in };
      if (l.k === 'strcmp' && r.k === 'num' && r.v === '0') return { k: 'cmp', ops: [op], es: l.es };
      val(l, line); val(r, line);
      if (r.k === 'str' && r.chr && r.v === '\\0' && l.k === 'idx' && (op === '=' || op === '≠')) return { k: 'cmp', ops: [op === '=' ? '≥' : '<'], es: [l.i, fn('long', [l.o])] };
      var a = type(l).k, b = type(r).k;
      if (a === 'chaine' || b === 'chaine') fail(line, a === 'car' || b === 'car' ? 'Un caractère s’écrit entre apostrophes : \'a\'' : 'En C, deux textes se comparent avec strcmp(ch1, ch2) == 0');
      if (a === 'tab' || b === 'tab') fail(line, 'Un tableau se compare case par case.');
      if (a === 'bool' && op !== '=' && op !== '≠') fail(line, 'Écris a < b && b < c.');
      if (a === 'bool' && b !== 'bool') r = r.k === 'num' ? { k: 'bool', v: r.v !== '0' } : fail(line, 'Cette comparaison n’a pas d’équivalent.');
      else if (b === 'bool' && a !== 'bool') fail(line, 'Cette comparaison n’a pas d’équivalent.');
      else if (a === 'car' && b !== 'car') l = fn('ord', [l]);
      else if (b === 'car' && a !== 'car') r = fn('ord', [r]);
      return { k: 'cmp', ops: [op], es: [l, r] };
    }
    function expr() {
      var line = here(), l = conj();
      while (take('||')) l = { k: 'or', l: truth(l, line), r: truth(conj(), line) };
      if (is('?')) fail(line, '« ? : » n’a pas d’équivalent : écris un « if ».');
      if (/^(?:[&|^]|<<|>>)$/.test(peek().v) && peek().t === 'op') fail(line, 'Le signe « ' + peek().v + ' » n’a pas d’équivalent en algorithme.');
      return l;
    }
    function conj() { var line = here(), l = equal(); while (take('&&')) l = { k: 'and', l: truth(l, line), r: truth(equal(), line) }; return l; }
    function equal() { var line = here(), l = relation(); while (is('==') || is('!=')) l = compare(toks[p++].v === '==' ? '=' : '≠', l, relation(), line); return l; }
    function relation() {
      var line = here(), l = sum(), map = { '<': '<', '>': '>', '<=': '≤', '>=': '≥' };
      while (peek().t === 'op' && own(map, peek().v)) l = compare(map[toks[p++].v], l, sum(), line);
      return l;
    }
    function sum() { var line = here(), l = prod(); while (is('+') || is('-')) l = arith(toks[p++].v, l, prod(), line); return l; }
    function prod() { var line = here(), l = unary(); while (is('*') || is('/') || is('%')) l = arith(toks[p++].v, l, unary(), line); return l; }
    function unary() {
      var line = here(), e, t;
      if (take('-')) return { k: 'neg', e: figure(unary(), line) };
      if (take('+')) return unary();
      if (is('++') || is('--')) fail(line, 'Mets « ' + peek().v + ' » seul sur sa ligne pour le traduire.');
      if (take('!')) {
        e = unary();
        if (e.k === 'strcmp') return { k: 'cmp', ops: ['='], es: e.es };
        t = truth(e, line);
        return t !== e && t.k === 'cmp' ? { k: 'cmp', ops: ['='], es: t.es } : { k: 'not', e: t };
      }
      if (take('&')) { e = unary(); if (e.k !== 'id' && e.k !== 'idx') fail(line, 'Après « & », mets une variable.'); return type(e).k === 'chaine' || type(e).k === 'tab' ? e : { k: 'addr', e: e }; }
      if (take('*')) { e = unary(); return e.k === 'addr' ? e.e : val({ k: 'null' }, line); }
      if (is('(') && peek(1).t === 'id' && own(BASE, peek(1).v)) {
        p++; t = baseType(); if (is('*')) val({ k: 'null' }, line); need(')');
        return cast(t, val(unary(), line), line);
      }
      return postfix();
    }
    function cast(t, e, line) {
      var from = type(e).k;
      if (from !== 'entier' && from !== 'reel' && from !== 'car') fail(line, 'Cette conversion n’a pas d’équivalent.');
      if (t.k === 'reel') return { k: 'conv', to: 'reel', a: from === 'car' ? fn('ord', [e]) : e };
      if (t.k === 'entier') return whole(e);
      if (t.k === 'car') return from === 'car' ? e : fn('chr', [plain(whole(e))]);
      return fail(line, 'Cette conversion n’a pas d’équivalent.');
    }
    function whole(e) { // what C puts in an int
      if (type(e).k === 'car') return fn('ord', [plain(e)]);
      if (e.k === 'conv' && type(e.a).k === 'entier') return e.a;
      return type(e).k === 'reel' ? fn('ent', [plain(e)]) : e;
    }
    function postfix() {
      var e = atom();
      for (;;) {
        var line = here();
        if (take('[')) {
          if (type(e).k !== 'tab' && type(e).k !== 'chaine') fail(line, type(e).k === 'car' || (e.k === 'idx') ? 'Les matrices ne sont pas encore traduites. Le programme C fonctionne quand même.' : '« ' + (e.n || '') + ' » n’est pas un tableau.');
          var i = figure(expr(), line); need(']');
          e = { k: 'idx', o: e, i: plain(i) };
        } else if (is('.') || is('->')) fail(line, 'Les enregistrements ne sont pas encore traduits. Le programme C fonctionne quand même.');
        else return e;
      }
    }
    function atom() {
      var t = peek(), e;
      if (t.t === 'num') { p++; return num(t.v); }
      if (t.t === 'chr') { p++; return { k: 'str', v: t.v, chr: true }; }
      if (t.t === 'str') { e = { k: 'str', v: '' }; while (peek().t === 'str') e.v += toks[p++].v; return e; }
      if (take('(')) { e = expr(); need(')'); return Object.assign({}, e, { paren: true }); }
      if (t.t !== 'id' || own(BASE, t.v) || /^(?:if|else|while|for|do|switch|case|default|return|break)$/.test(t.v)) fail(t.line, 'Il manque une valeur avant ' + shown() + '.');
      if (NO_WORD.test(t.v)) noWord(t);
      p++;
      if (t.v === 'true' || t.v === 'false') return { k: 'bool', v: t.v === 'true' };
      if (t.v === 'NULL') return { k: 'null' };
      if (is('(')) return call(t.v, t.line);
      if (!lookup(env(), t.v)) fail(t.line, own(byName, t.v) ? 'Mets des parenthèses : ' + t.v + '()' : '« ' + t.v + ' » n’est pas déclarée : ajoute par exemple  int ' + t.v + ';');
      e = id(t.v);
      return cur.refs && own(cur.refs, t.v) ? { k: 'addr', e: e } : e;
    }
    function list() { var a = []; need('('); if (!is(')')) do a.push(expr()); while (take(',')); need(')'); return a; }
    function texts(a, line) { a.forEach(function (e) { if (type(val(e, line)).k !== 'chaine') fail(line, type(e).k === 'car' ? 'Ici il faut un texte entre guillemets, pas un caractère.' : 'Ici il faut un texte.'); }); return a.map(plain); }
    function call(n, line) {
      var a = list(), known = /^(?:strcmp|strstr|strchr|strlen|sqrt|fabs|abs|round|floor|trunc|toupper|isdigit|atoi|atof|rand|getchar|pos|estnum)$/, count = /^(?:strcmp|strstr|strchr|pos)$/.test(n) ? 2 : /^(?:rand|getchar)$/.test(n) ? 0 : 1;
      if (own(byName, n)) return { k: 'call', n: n, a: given(byName[n], a, line), line: line };
      if (n === 'pow') fail(line, 'La puissance n’a pas d’équivalent en algorithme : écris x * x, ou une boucle.');
      if (!known.test(n) || (own(HELPER_NAMES, n) && !helped[n])) fail(line, /^(?:printf|scanf|strcpy|strcat|puts|gets)$/.test(n) ? 'Mets « ' + n + ' » seul sur sa ligne.' : 'La fonction « ' + n + ' » n’a pas d’équivalent en algorithme.');
      if (a.length !== count) fail(line, '« ' + n + ' » attend ' + count + (count > 1 ? ' valeurs.' : ' valeur.'));
      switch (n) {
        case 'rand': return { k: 'rand' };
        case 'getchar': return { k: 'getchar' };
        case 'strcmp': return { k: 'strcmp', es: texts(a, line) };
        case 'strstr': a = texts(a, line); return { k: 'find', in: { k: 'in', e: a[1], set: a[0] } };
        case 'strchr': texts([a[0]], line); return { k: 'find', in: { k: 'in', e: coerce(a[1], T.car, line), set: a[0] } };
        case 'pos': return fn('pos', texts(a, line));
        case 'strlen': return fn('long', texts(a, line));
        case 'estnum': return fn('estnum', texts(a, line));
        case 'atoi': case 'atof': return Object.assign(fn('valeur', texts(a, line)), { to: n === 'atof' ? 'reel' : 'entier' });
        case 'toupper': case 'isdigit': return fn(n === 'toupper' ? 'majus' : 'estnum', [plain(coerce(a[0], T.car, line))]);
      }
      a = [plain(figure(a[0], line))];
      if (n === 'sqrt') return fn('racine', a);
      if (n === 'abs') return fn('abs', [plain(whole(a[0]))]);
      if (n === 'fabs') return { k: 'conv', to: 'reel', a: fn('abs', a) };
      return { k: 'conv', to: 'reel', a: fn(n === 'round' ? 'arrondi' : 'ent', a) };
    }
    function given(m, a, line) {
      if (a.length !== m.params.length) fail(line, '« ' + m.name + ' » attend ' + m.params.length + (m.params.length > 1 ? ' valeurs.' : ' valeur.'));
      return a.map(function (e, i) {
        var param = m.params[i];
        if (param.ref) return e.k === 'addr' ? e.e : fail(line, 'Ici il faut l’adresse d’une variable, avec « & » : ' + m.name + '(&x)');
        return coerce(e, param.type, line);
      });
    }
    /** The value as C stores it in a variable of this type. */
    function coerce(e, t, line) {
      val(e, line);
      var from = type(e).k;
      if (t.k === 'tab' || t.k === 'chaine') return from === t.k ? plain(e) : fail(line, t.k === 'tab' ? 'Ici il faut un tableau entier.' : 'Ici il faut un texte entre guillemets.');
      if (from === 'chaine' || from === 'tab') fail(line, t.k === 'car' && from === 'chaine' ? 'Un caractère s’écrit entre apostrophes : \'a\'' : 'Un ' + (from === 'tab' ? 'tableau' : 'texte') + ' ne va pas dans une variable de ce type.');
      if (t.k === 'bool') return plain(truth(e, line));
      if (from === 'bool') fail(line, 'Déclare cette variable avec « bool » (et #include <stdbool.h>) pour y mettre une condition.');
      if (t.k === 'car') return from === 'car' ? plain(e) : fn('chr', [plain(whole(e))]);
      return plain(t.k === 'entier' ? whole(e) : from === 'car' ? fn('ord', [plain(e)]) : e);
    }

    // ── Declarations ──
    function baseType() {
      var t = peek(), k = null;
      while (peek().t === 'id' && own(BASE, peek().v)) { var next = BASE[toks[p++].v]; if (next && !(k && next === 'entier')) k = next; }
      if (!k) fail(t.line, 'Il manque le type avant ' + shown() + '.');
      return k === 'void' ? { k: 'void' } : T[k];
    }
    function atType() { var t = peek(); if (t.t === 'id' && NO_WORD.test(t.v)) noWord(t); return t.t === 'id' && own(BASE, t.v); }
    function declare(n, t, line) {
      if (own(cur.vars, n) && !same(cur.vars[n], t)) fail(line, '« ' + n + ' » est déclarée deux fois avec deux types.');
      if (cur !== main || hasMain) { if (cur === main && own(main.globals, n)) fail(line, '« ' + n + ' » est déjà déclarée au début du programme.'); } else main.globals[n] = true;
      cur.vars[n] = t;
    }
    main.globals = {};
    function constant(n) { return cur.consts.concat(main.consts).some(function (c) { return c.n === n; }); }
    function declaration(into) {
      var fixed = is('const') || is('const', 1), t = baseType();
      if (t.k === 'void') fail(here(), '« void » s’utilise seulement pour une fonction.');
      do declarator(t, fixed, into); while (take(','));
    }
    function declarator(t, fixed, into) {
      var star = take('*'), line = here(), n = name(), dims = [], e;
      while (take('[')) { dims.push(is(']') ? null : clean(plain(figure(expr(), line)))); need(']'); }
      if (star && !(t.k === 'car' && !dims.length && is('=') && peek(1).t === 'str')) val({ k: 'null' }, line);
      if (dims.length > (t.k === 'car' ? 2 : 1)) fail(line, 'Les matrices ne sont pas encore traduites. Le programme C fonctionne quand même.');
      if (fixed && !dims.length && !star && is('=')) {
        p++; e = clean(coerce(expr(), t, line));
        declare(n, t, line);
        if (Object.keys(names(e)).every(constant)) cur.consts.push({ n: n, e: e, line: line }); else into.push({ k: 'assign', t: id(n), e: e, line: line });
        return;
      }
      var kind = t.k === 'car' && (star || dims.length === 1) ? T.chaine : !dims.length ? t : { k: 'tab', size: dims[0], of: t.k === 'car' ? T.chaine : t };
      if (kind.k !== 'tab') {
        if (kind !== t && dims[0] === null && !is('=')) fail(line, 'Donne la taille du texte : char ' + n + '[100];');
        e = take('=') ? is('{') ? fail(line, 'Donne cette valeur en texte, par exemple "abc".') : clean(coerce(expr(), kind, line)) : null;
        declare(n, kind, line);
        if (e) into.push({ k: 'assign', t: id(n), e: e, line: line });
        return;
      }
      if (take('=')) {
        if (!take('{')) fail(line, 'Les valeurs d’un tableau s’écrivent entre accolades : {1, 2, 3}');
        var items = [];
        for (;;) { comments(into); if (is('}')) break; items.push(clean(coerce(expr(), kind.of, line))); comments(into); if (!take(',')) break; }
        need('}');
        var size = kind.size ? intValue(kind.size) : items.length;
        if (!kind.size) kind.size = num(items.length);
        if (size === null || size > Math.max(20, items.length)) fail(line, 'Pour traduire ce tableau, remplis-le avec une boucle « for ».');
        while (items.length < size) items.push(kind.of.k === 'chaine' ? { k: 'str', v: '' } : kind.of.k === 'bool' ? { k: 'bool', v: false } : num(0)); // C fills the rest with 0
        items.forEach(function (v, i) { into.push({ k: 'assign', t: { k: 'idx', o: id(n), i: num(i) }, e: v, line: line }); });
      } else if (!kind.size) fail(line, 'Donne la taille du tableau : ' + n + '[20]');
      declare(n, kind, line);
    }

    // ── Statements ──
    function block() {
      var into = [];
      if (!take('{')) { statement(into); return into; }
      while (!is('}')) { if (peek().t === 'eof') need('}'); statement(into); }
      p++;
      return into;
    }
    function unclosed() { return toks.reduce(function (n, t) { return t.t !== 'op' ? n : t.v === '{' ? n + 1 : t.v === '}' ? n - 1 : n; }, 0) > 0; }
    function condition() { need('('); var line = here(), e = clean(plain(truth(expr(), line))); need(')'); return e; }
    function comments(into) { while (peek().t === 'com') { into.push({ k: 'comment', v: peek().v, line: peek().line }); p++; } }
    function statement(into) {
      var t = peek(), line = t.line, s, e;
      if (t.t === 'com') return comments(into);
      if (take(';')) return;
      if (is('{')) { block().forEach(function (x) { into.push(x); }); return; }
      if (atType()) { declaration(into); need(';'); return; }
      if (take('if')) {
        s = { k: 'if', branches: [], other: null, line: line };
        for (;;) {
          e = condition(); s.branches.push({ c: e, b: block() });
          for (var n = 0; peek(n).t === 'com';) n++;
          if (!is('else', n)) break;
          var kept = []; comments(kept); p++;
          if (take('if')) { s.branches[s.branches.length - 1].b = s.branches[s.branches.length - 1].b.concat(kept); continue; }
          s.other = kept.concat(block()); break;
        }
        into.push(s);
      } else if (take('while')) loop(condition(), block(), into, line);
      else if (take('do')) {
        s = { k: 'repeat', b: block(), line: line }; comments(s.b);
        need('while'); e = condition(); need(';');
        s.c = negate(e); into.push(s);
      } else if (take('for')) forLoop(into, line);
      else if (take('switch')) into.push(choice(line));
      else if (take('break')) { need(';'); into.push({ k: 'break', line: line }); }
      else if (take('return')) {
        e = is(';') ? null : expr(); need(';');
        if (cur === main) { if (is('}') && main.open === 1) return; fail(line, unclosed() ? 'Il manque une accolade « } » avant cette ligne.' : 'Dans main, « return » se met seulement à la fin.'); }
        if (!e) { if (is('}') && !cur.isFn && cur.open === 1) return; fail(line, '« return » seul n’a pas d’équivalent.'); }
        if (!cur.isFn) fail(line, 'Une fonction « void » ne retourne pas de valeur.');
        into.push({ k: 'return', e: clean(coerce(e, cur.ret, line)), line: line });
      } else if (is('else')) fail(line, '« else » doit suivre un « if ». Vérifie les accolades.');
      else if (is('case') || is('default')) fail(line, '« ' + t.v + ' » s’utilise dans un « switch ».');
      else { do simple(into); while (take(',')); need(';'); }
    }
    function loop(c, b, into, line) {
      var last = b[b.length - 1];
      if (c.k === 'bool' && c.v && last && last.k === 'if' && last.branches.length === 1 && !last.other && last.branches[0].b.length === 1 && last.branches[0].b[0].k === 'break') {
        into.push({ k: 'repeat', b: b.slice(0, -1), c: last.branches[0].c, line: line });
      } else into.push({ k: 'while', c: c, b: b, line: line });
    }
    function forLoop(into, line) {
      var before = [], after = [], c = { k: 'bool', v: true };
      need('(');
      if (atType()) declaration(before); else if (!is(';')) do simple(before); while (take(','));
      need(';');
      if (!is(';')) c = clean(plain(truth(expr(), line)));
      need(';');
      if (!is(')')) do simple(after); while (take(','));
      need(')');
      var b = block(), first = before[before.length - 1], next = after[0], changed = {}, step = null;
      each(b, function (x) { targets(x).concat(x.out || []).forEach(function (t) { changed[base(t)] = true; }); if (x.k === 'for') changed[x.v] = true; });
      if (after.length === 1 && first && first.k === 'assign' && first.t.k === 'id' && type(first.t).k === 'entier' && next.k === 'assign' && same(next.t, first.t) &&
        next.e.k === 'bin' && same(next.e.l, first.t) && /^[+-]$/.test(next.e.op) && intValue(next.e.r)) step = (next.e.op === '+' ? 1 : -1) * intValue(next.e.r);
      var up = step > 0, op = c.k === 'cmp' && c.ops.length === 1 && same(c.es[0], first && first.t) ? c.ops[0] : '';
      if (!step || !(up ? /^[<≤]$/ : /^[>≥]$/).test(op) || changed[first.t.n] || Object.keys(names(c.es[1])).some(function (n) { return changed[n] || n === first.t.n; })) {
        before.forEach(function (x) { into.push(x); });
        return loop(c, b.concat(after), into, line);
      }
      before.slice(0, -1).forEach(function (x) { into.push(x); });
      into.push({ k: 'for', v: first.t.n, from: first.e, to: op === '<' ? shift(plain(c.es[1]), -1) : op === '>' ? shift(plain(c.es[1]), 1) : c.es[1], step: step, b: b, line: line });
    }
    function choice(line) {
      need('('); var e = clean(plain(val(expr(), line))), t = type(e), s = { k: 'case', e: e, cases: [], other: null, line: line }, kept = [];
      if (t.k !== 'entier' && t.k !== 'car') fail(line, '« switch » s’utilise avec un entier ou un caractère.');
      need(')'); need('{');
      while (!take('}')) {
        comments(kept);
        if (take('}')) break;
        var labels = [], other = false, at = here(), b = kept.splice(0);
        while (is('case') || is('default')) {
          if (take('default')) other = true;
          else { p++; var v = sum(); if (v.k === 'id' && !constant(v.n)) fail(at, 'Après « case », mets une valeur.'); labels.push({ v: clean(coerce(v, t, at)) }); }
          need(':'); comments(b);
        }
        if (!labels.length && !other) fail(at, 'Dans « switch », commence par « case 1 : ».');
        while (!is('case') && !is('default') && !is('}')) { if (peek().t === 'eof') need('}'); statement(b); }
        var last = b[b.length - 1];
        if (last && last.k === 'break') b.pop();
        else if (!is('}') && !(last && last.k === 'return')) fail(at, 'Il manque « break; » à la fin de ce « case ».');
        if (other) s.other = b; else s.cases.push({ labels: labels, b: b });
      }
      return s;
    }
    function store(target, e, into, line) {
      var t = type(target);
      if (target.k === 'id' && constant(target.n)) fail(line, '« ' + target.n + ' » est une constante.');
      if (t.k === 'tab' || t.k === 'chaine') fail(line, t.k === 'tab' ? 'En C, un tableau se remplit case par case.' : 'En C, un texte se donne avec strcpy(' + (target.n || 'ch') + ', "…");');
      target = clean(target);
      if (e.k === 'getchar') { if (t.k !== 'car') fail(line, 'getchar() donne un caractère : utilise une variable « char ».'); into.push({ k: 'read', t: target, type: 'car', line: line }); return; }
      if (target.k === 'idx' && t.k === 'car' && e.k === 'str' && e.v === '\\0') { into.push({ k: 'assign', t: target.o, e: fn('sous', [target.o, num(0), target.i]), line: line }); return; }
      into.push({ k: 'assign', t: target, e: clean(coerce(e, t, line)), line: line });
    }
    function variable(e, line) { if (e.k !== 'id' && e.k !== 'idx') { val(e, line); fail(line, 'À gauche de « = », mets une variable.'); } return e; }
    function simple(into) {
      var t = peek(), line = t.line, e, op;
      if (is('++') || is('--')) { op = toks[p++].v[0]; e = variable(unary(), line); return store(e, arith(op, e, num(1), line), into, line); }
      if (t.t === 'id' && is('(', 1) && !own(byName, t.v) && library(into, t.v, line)) return;
      e = unary();
      op = peek();
      if (op.v === '++' || op.v === '--') { p++; variable(e, line); return store(e, arith(op.v[0], e, num(1), line), into, line); }
      if (op.t === 'op' && /^[+\-*/%]=$/.test(op.v)) { p++; variable(e, line); return store(e, arith(op.v[0], e, expr(), line), into, line); }
      if (op.t === 'op' && op.v === '=') {
        p++; variable(e, line);
        var chain = [e], v = expr();
        while (take('=')) { chain.push(variable(v, line)); v = expr(); }
        for (var i = chain.length - 1; i >= 0; i--) store(chain[i], i === chain.length - 1 ? v : chain[i + 1], into, line);
        return;
      }
      if (e.k === 'call') {
        var m = byName[e.n];
        if (m.isFn) fail(line, '« ' + m.name + ' » retourne une valeur : garde-la, par exemple x = ' + m.name + '(…);');
        into.push({ k: 'call', n: e.n, a: clean(e.a), line: line, out: clean(e.a.filter(function (x, n) { return m.params[n].ref; })) }); return;
      }
      fail(line, 'Cette ligne n’est pas complète.');
    }
    function conversions(f, line) { // "a %d b" → ['a ', {c:'d'}, ' b']
      var out = [], at = 0, re = /%(?:%|[-+ #0]*\d*(?:\.\d+)?(?:hh|h|ll|l|L)?([a-zA-Z])|)/g, m, lit = '';
      while ((m = re.exec(f))) {
        lit += f.slice(at, m.index); at = m.index + m[0].length;
        if (m[0] === '%%') { lit += '%'; continue; }
        if (!m[1] || !/[dioucsfeEgG]/.test(m[1]) || m[1] === 'o') fail(line, 'Le format « ' + (m[0] || '%') + ' » n’a pas d’équivalent. Pour écrire le signe %, mets %%.');
        out.push(lit, { c: m[1] }); lit = '';
      }
      out.push(lit + f.slice(at));
      return out;
    }
    function values(f, a, line) { // items of Écrire
      var items = [], n = 0;
      conversions(f, line).forEach(function (x, i, whole) {
        if (typeof x === 'string') {
          var between = i > 0 && i < whole.length - 1;
          if (between ? x !== ' ' : x) items.push({ k: 'str', v: x });
          return;
        }
        var e = a[n++];
        if (!e) fail(line, 'Il y a plus de % que de valeurs.');
        val(e, line);
        var t = type(e).k, wanted = { c: 'car', s: 'chaine' }[x.c] || (/[diu]/.test(x.c) ? 'entier' : 'reel');
        if (wanted === 'car' && t === 'entier') e = fn('chr', [e]);
        else if (wanted === 'entier' && t === 'car') e = fn('ord', [e]);
        else if (t !== wanted && !(wanted === 'entier' && t === 'bool')) fail(line, 'Le format « %' + x.c + ' » ne va pas avec cette valeur.');
        items.push(clean(plain(e)));
      });
      if (n < a.length) fail(line, 'Il y a plus de valeurs que de %.');
      return items;
    }
    function library(into, n, line) { // true when this function is a statement of its own
      var a, e, t, f;
      if (/^(?:system|getch|getche|clrscr|fflush|srand|sleep|setvbuf)$/.test(n) || (n === 'getchar' && is(')', 2))) { // nothing to say in an algorithm
        p++; for (var depth = 0; ;) { if (peek().t === 'eof') need(')'); if (is('(')) depth++; if (is(')')) depth--; p++; if (!depth) return true; }
      }
      if (!/^(?:printf|scanf|puts|putchar|gets|fgets|strcpy|strcat|strncat|sprintf|sous_chaine|effacer|majus)$/.test(n) || (own(HELPER_NAMES, n) && !helped[n])) return false;
      p++;
      if (n === 'fgets') { need('('); a = [expr()]; need(','); expr(); need(','); need('stdin'); need(')'); n = 'gets'; } else a = list();
      if (!a.length) fail(line, '« ' + n + ' » attend une valeur.');
      if (n === 'printf' || n === 'puts') {
        if (n === 'puts' || a[0].k !== 'str') { into.push({ k: 'write', a: texts([a[0]], line), line: line }); return true; }
        f = a[0].v;
        if (!f) return true;
        e = values(f.replace(/\\n$/, ''), a.slice(1), line);
        into.push({ k: 'write', a: e.length ? e : [{ k: 'str', v: '' }], line: line }); return true;
      }
      if (n === 'putchar') { into.push({ k: 'write', a: [clean(coerce(a[0], T.car, line))], line: line }); return true; }
      if (n === 'scanf') {
        if (a[0].k !== 'str') fail(line, 'scanf commence par un format : scanf("%d", &n);');
        f = a[0].v.replace(/\\n|\s/g, '').match(/%(?:\d*\[[^\]]*\]|\d*(?:h|l|L)*[a-zA-Z])|[^%]+|%/g) || [];
        if (f.length !== a.length - 1) fail(line, f.length > a.length - 1 ? 'Il y a plus de % que de variables.' : 'Il y a plus de variables que de %.');
        f.forEach(function (spec, i) {
          var c = spec[0] === '%' ? /\[/.test(spec) ? 's' : spec[spec.length - 1] : '', target = a[i + 1], kind = { d: 'entier', i: 'entier', u: 'entier', f: 'reel', g: 'reel', e: 'reel', c: 'car', s: 'chaine' }[c];
          if (!kind) fail(line, 'Dans scanf, mets seulement les formats, par exemple "%d".');
          if (target.k === 'addr') target = target.e; else if (type(val(target, line)).k !== 'chaine') fail(line, 'Dans scanf, n’oublie pas le « & » : &' + (base(target) || 'n'));
          if (type(target).k !== kind) fail(line, 'Le format « %' + c + ' » ne va pas avec cette variable.');
          into.push({ k: 'read', t: clean(target), type: kind, line: line });
        });
        return true;
      }
      // Texts: strcpy, strcat, strncat, sprintf and the small functions write in their first value.
      var to = a[0];
      if ((to.k !== 'id' && to.k !== 'idx') || type(to).k !== 'chaine') fail(line, 'La première valeur de « ' + n + ' » doit être un texte (char ch[100]).');
      to = clean(to);
      var count = { gets: 1, strcpy: 2, strcat: 2, strncat: 3, sous_chaine: 4, effacer: 4, majus: 2 }[n];
      if (count && a.length !== count) fail(line, '« ' + n + ' » attend ' + count + (count > 1 ? ' valeurs.' : ' valeur.'));
      if (n === 'gets') { into.push({ k: 'read', t: to, type: 'chaine', line: line }); return true; }
      if (n === 'strcpy') e = texts([a[1]], line)[0];
      else if (n === 'strcat' || n === 'strncat') {
        if (n === 'strcat') t = texts([a[1]], line)[0];
        else if (a[1].k === 'addr' && type(a[1].e).k === 'car' && a[2].v === '1') t = a[1].e;
        else fail(line, '« strncat » se traduit seulement pour ajouter un caractère : strncat(ch, &c, 1);');
        var last = into[into.length - 1]; // strcpy then strcat: one line of the algorithm
        if (last && last.k === 'assign' && last.joins && same(last.t, to) && !own(names(t), base(to))) { last.e = last.e.k === 'str' && !last.e.v ? clean(t) : bin('+', last.e, clean(t)); return true; }
        e = bin('+', to, t);
      } else if (n === 'sprintf') {
        if (!a[1] || a[1].k !== 'str') fail(line, 'sprintf attend un format : sprintf(ch, "%d", n);');
        var v = [];
        conversions(a[1].v, line).forEach(function (x) { if (typeof x === 'string') { if (x) v.push({ k: 'str', v: x }); } else v.push(x); });
        var at = 2;
        v = v.map(function (x) {
          if (!x.c) return x;
          var one = values('%' + x.c, a[at] ? [a[at]] : [], line)[0]; at++;
          return isText(typeOf(one, env(), byName)) ? one : fn('convch', [one]);
        });
        if (at !== a.length) fail(line, 'Il y a plus de valeurs que de %.');
        if (!v.length) v.push({ k: 'str', v: '' });
        e = v.reduce(function (l, r) { return bin('+', l, r); });
      } else e = n === 'majus' ? fn('majus', texts([a[1]], line)) : fn(HELPER_NAMES[n], [texts([a[1]], line)[0], plain(figure(a[2], line)), plain(figure(a[3], line))]);
      into.push({ k: 'assign', t: to, e: clean(e), line: line, joins: n === 'strcpy' || n === 'strcat' || n === 'strncat' });
      return true;
    }

    // ── The file ──
    function parameters(m) {
      need('(');
      if (is('void') && is(')', 1)) p++;
      if (is(')')) { p++; return []; }
      var out = [];
      do {
        if (!atType()) fail(here(), 'Donne le type de chaque paramètre : int ' + (peek().t === 'id' ? peek().v : 'x'));
        var t = baseType(), star = take('*'), line = here(), n = peek().t === 'id' ? name() : '', dims = [];
        if (is('*') || t.k === 'void') val({ k: 'null' }, line);
        while (take('[')) { dims.push(is(']') ? null : clean(plain(figure(expr(), line)))); need(']'); }
        if (dims.length > (t.k === 'car' ? 2 : 1)) fail(line, 'Les matrices ne sont pas encore traduites. Le programme C fonctionne quand même.');
        out.push({ n: n, base: t, star: star, dims: dims });
      } while (take(','));
      need(')');
      return out;
    }
    function shape(m, params) { // int *x is « @x », unless the function uses it as an array
      var end = p, depth = 0, used = {};
      if (is('{')) do { var v = toks[end]; if (v.t === 'op' && v.v === '{') depth++; if (v.t === 'op' && v.v === '}') depth--; if (v.t === 'id' && toks[end + 1] && toks[end + 1].v === '[') used[v.v] = 'cells'; else if (v.t === 'id' && toks[end - 1].v === '*' && !used[v.v]) used[v.v] = 'value'; end++; } while (depth && end < toks.length);
      m.params = params.map(function (x) {
        var t = x.base, ref = false;
        if (x.dims.length === 2) t = { k: 'tab', size: null, of: T.chaine };
        else if (t.k === 'car' && (x.dims.length || (x.star && used[x.n] !== 'value'))) t = T.chaine;
        else if (x.dims.length || (x.star && used[x.n] === 'cells')) t = { k: 'tab', size: x.dims[0] || null, of: t };
        else ref = x.star;
        return { n: x.n, type: t, ref: ref };
      });
    }
    function topLevel() {
      if (peek().t === 'def') {
        var d = toks[p++], save = [toks, p];
        toks = lexC(d.value).map(function (t) { return Object.assign(t, { line: d.line }); }); p = 0;
        var e = clean(plain(val(expr(), d.line)));
        if (peek().t !== 'eof') fail(d.line, 'Écris la constante comme ceci : #define N 20 (sans « ; »).');
        toks = save[0]; p = save[1];
        main.consts.push({ n: d.v, e: e, line: d.line }); main.vars[d.v] = type(e); return;
      }
      if (take(';')) return;
      if (!atType() && !(is('main') && is('(', 1))) fail(here(), is('}') ? 'Il y a une accolade « } » en trop.' : 'Mets cette ligne dans main, entre { et }.');
      var from = p, ret = is('main') ? T.entier : (is('const') ? null : baseType()), star = ret && is('*');
      if (ret && !star && is('(', 1) && peek().t === 'id') {
        var line = here(), n = name(), m;
        if (own(HELPER_NAMES, n)) { // written by the translator, unchanged
          var kind = HELPER_NAMES[n], text = bare(lexC(HELPERS[kind]).slice(0, -1)), size = text.split(' ').length;
          if (bare(toks.slice(from, from + size)) === text) { p = from + size; helped[n] = true; return; }
        }
        if (n === 'main') {
          if (hasMain) fail(line, 'Il y a deux « main ».');
          need('('); while (!is(')')) { if (peek().t === 'eof') need(')'); p++; } p++;
          hasMain = true; cur = main;
          if (!is('{')) need('{');
          run(main); return;
        }
        m = own(byName, n) ? byName[n] : { name: n, isFn: ret.k !== 'void', ret: ret.k === 'void' ? undefined : ret, params: [], vars: {}, consts: [], body: [], line: line };
        if (m.defined) fail(line, 'La fonction « ' + n + ' » est écrite deux fois.');
        var params = parameters(m);
        if (take(';')) { // announced: read its real parameters where it is written
          for (var at = p; at < toks.length; at++) if (toks[at].v === n && toks[at + 1].v === '(' && toks[at - 1].t === 'id' && own(BASE, toks[at - 1].v)) break;
          if (at >= toks.length) fail(line, 'La fonction « ' + n + ' » est annoncée mais pas écrite.');
          var back = p; p = at + 1; params = parameters(m); shape(m, params); p = back;
          byName[n] = m; return;
        }
        if (!is('{')) need('{');
        shape(m, params); byName[n] = m; m.defined = true; m.line = line; m.refs = {};
        m.params.forEach(function (x) { if (!x.n) fail(line, 'Donne un nom à chaque paramètre.'); m.vars[x.n] = x.type; if (x.ref) m.refs[x.n] = true; });
        program.modules.push(m); cur = m; run(m); cur = main;
        return;
      }
      p = from; declaration(main.body); need(';');
    }
    function run(s) { // the block of a function; `open` tells « return » whether it is the last line
      p++;
      s.body = s.body.concat(notes.splice(0));
      while (!is('}')) { if (peek().t === 'eof') need('}'); s.open = is('return') ? 1 : 2; statement(s.body); }
      p++;
    }

    while (peek().t !== 'eof') { if (peek().t === 'com') comments(notes); else topLevel(); }
    main.body = main.body.concat(notes);
    var scopes = [main].concat(program.modules);
    scopes.forEach(function (s) { each(s.body, function (x) { if (x.k === 'break') fail(x.line, '« break » n’a pas d’équivalent : mets la condition dans « while ».'); }); });

    // int T[]: the size is the one of the tableau given. A tableau or a text that a procedure changes is « @ ».
    for (var pass = 0; pass < 3; pass++) {
      scopes.forEach(function (s) {
        cur = s;
        walk(s.body, function (x) {
          if (x.k !== 'call' || !own(byName, x.n)) return;
          byName[x.n].params.forEach(function (param, i) { if (param.type.k === 'tab' && !param.type.size) param.type.size = type(x.a[i]).size || null; });
        });
        if (s === main || s.isFn) return;
        each(s.body, function (x) {
          var changed = targets(x).concat(x.k === 'call' ? x.a.filter(function (a, i) { return byName[x.n].params[i].ref; }) : []).map(base);
          s.params.forEach(function (param) { if (changed.indexOf(param.n) >= 0 && /^(?:tab|chaine)$/.test(param.type.k)) param.ref = true; });
        });
      });
    }
    program.modules.forEach(function (m) { m.params.forEach(function (x) { if (x.type.k === 'tab' && !x.type.size) x.type.size = num(100); }); });
    return program;
  }

  A.toC = function (text, before) { return core.guarded(core.parseAlgo, function (program) { return toCCode(program, before); })(text); };
  A.fromC = core.guarded(function (text) { return parseC(text.replace(/\t/g, '    ')); }, core.toAlgoCode);
  A.C_EMPTY = EMPTY;
})(typeof window === 'undefined' ? globalThis : window);
