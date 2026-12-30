// =====================================================
// Algorithme tunisien ⇄ Python, both ways, for Code Pratique « Algo ».
// Both parsers build the same small tree, both generators read it, so the two directions follow one equivalence table
// (docs/ALGO_PYTHON.md). Nothing is guessed silently: what has no equivalent stops with { line, message } in French.
//   SyntaAlgo.toPython(text) / SyntaAlgo.toAlgo(text) → { ok: true, code } or { ok: false, line, message }
// No DOM here: tests/algo-python.test.js runs this file alone. The editor side is algo-mode.js.
// =====================================================
(function (root) {
  'use strict';

  function Problem(line, message) { this.line = line; this.message = message; }
  function fail(line, message) { throw new Problem(line, message); }
  function norm(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function squash(s) { return norm(s).replace(/_/g, ''); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  var ID_START = /[\p{L}_]/u, ID_PART = /[\p{L}\p{N}_]/u;
  var T = { entier: { k: 'entier' }, reel: { k: 'reel' }, bool: { k: 'bool' }, car: { k: 'car' }, chaine: { k: 'chaine' } };
  var num = function (v) { return { k: 'num', v: String(v) }; };
  var id = function (n) { return { k: 'id', n: n }; };
  var fn = function (n, a) { return { k: 'fn', n: n, a: a }; };
  var bin = function (op, l, r) { return { k: 'bin', op: op, l: l, r: r }; };

  // Predefined functions: algorithm spelling, number of values, result type.
  var FN = {
    long: ['Long', 1, 'entier'], pos: ['Pos', 2, 'entier'], sous: ['Sous_chaine', 3, 'chaine'], effacer: ['Effacer', 3, 'chaine'],
    majus: ['Majus', 1, 'chaine'], convch: ['Convch', 1, 'chaine'], valeur: ['Valeur', 1, null], estnum: ['Estnum', 1, 'bool'],
    ord: ['Ord', 1, 'entier'], chr: ['Chr', 1, 'car'], ent: ['Ent', 1, 'entier'], arrondi: ['Arrondi', 1, 'entier'],
    abs: ['Abs', 1, null], racine: ['RacineCarré', 1, 'reel'], alea: ['Aléa', 2, 'entier'],
  };
  var FN_BY_NAME = { souschaine: 'sous', racinecarre: 'racine', racinecarree: 'racine' };
  Object.keys(FN).forEach(function (key) { FN_BY_NAME[squash(FN[key][0])] = key; });

  function same(a, b) {
    var skip = function (key, value) { return key === 'line' || key === 'paren' ? undefined : value; };
    return JSON.stringify(a, skip) === JSON.stringify(b, skip);
  }
  function each(list, visit) { // every statement, nested ones included
    list.forEach(function (s) { visit(s); bodies(s).forEach(function (b) { each(b, visit); }); });
  }
  function bodies(s) {
    if (s.k === 'if') return s.branches.map(function (b) { return b.b; }).concat(s.other ? [s.other] : []);
    if (s.k === 'case') return s.cases.map(function (c) { return c.b; }).concat(s.other ? [s.other] : []);
    return s.b ? [s.b] : [];
  }
  /** n + 1 written the way a student would: 10 → 11, n - 1 → n, n → n + 1. */
  function shift(e, by) {
    if (e.k === 'num' && /^\d+$/.test(e.v)) return signed(Number(e.v) + by);
    if (e.k === 'neg' && e.e.k === 'num' && /^\d+$/.test(e.e.v)) return signed(by - Number(e.e.v));
    if (e.k === 'bin' && (e.op === '+' || e.op === '-') && e.r.k === 'num' && /^\d+$/.test(e.r.v)) {
      var total = (e.op === '+' ? 1 : -1) * Number(e.r.v) + by;
      return total === 0 ? e.l : bin(total > 0 ? '+' : '-', e.l, num(Math.abs(total)));
    }
    return bin(by > 0 ? '+' : '-', e, num(Math.abs(by)));
  }
  function signed(n) { return n < 0 ? { k: 'neg', e: num(-n) } : num(n); }
  function intValue(e) {
    if (e.k === 'num' && /^\d+$/.test(e.v)) return Number(e.v);
    if (e.k === 'neg' && e.e.k === 'num' && /^\d+$/.test(e.e.v)) return -Number(e.e.v);
    return null;
  }

  // ── Types ──────────────────────────────────────────────────────────────────────────────────────────────────────
  function lookup(env, name) { return own(env.vars, name) ? env.vars[name] : env.up ? lookup(env.up, name) : undefined; }
  function typeOf(e, env, modules) {
    var l, r;
    switch (e.k) {
      case 'num': return /[.e]/i.test(e.v) ? T.reel : T.entier;
      case 'str': return e.chr ? T.car : T.chaine; // chr: 'a' of C
      case 'bool': case 'cmp': case 'and': case 'or': case 'not': case 'in': return T.bool;
      case 'id': return lookup(env, e.n);
      case 'neg': return typeOf(e.e, env, modules);
      case 'idx': l = typeOf(e.o, env, modules); return !l ? undefined : l.k === 'tab' ? l.of : T.car;
      case 'slice': return T.chaine;
      case 'input': case 'zero': return T[e.to];
      case 'conv': return T[e.to];
      case 'call': return own(modules, e.n) ? modules[e.n].ret : undefined;
      case 'fn': return e.n === 'abs' ? typeOf(e.a[0], env, modules) : e.n === 'valeur' ? T[e.to || 'entier'] : T[FN[e.n][2]];
      case 'bin':
        if (e.op === '/') return T.reel;
        if (e.op === 'div' || e.op === 'mod') return T.entier;
        l = typeOf(e.l, env, modules); r = typeOf(e.r, env, modules);
        if (isText(l) || isText(r)) return T.chaine;
        if ((l && l.k === 'reel') || (r && r.k === 'reel')) return T.reel;
        return l && r ? T.entier : undefined;
    }
    return undefined;
  }
  function isText(t) { return Boolean(t && (t.k === 'chaine' || t.k === 'car')); }

  // ── Algorithme: words ──────────────────────────────────────────────────────────────────────────────────────────
  var KW = {
    si: 1, alors: 1, sinon: 1, sinonsi: 1, pour: 1, faire: 1, tantque: 1, repeter: 1, selon: 1, debut: 1, fin: 1, finsi: 1, finpour: 1,
    fintantque: 1, finselon: 1, fonction: 1, procedure: 1, algorithme: 1, retourner: 1, et: 1, ou: 1, non: 1, div: 1, mod: 1, vrai: 1, faux: 1,
  };
  var KW_ALIAS = { fintq: 'fintantque', retourne: 'retourner', finfonction: 'fin', finprocedure: 'fin', finalgorithme: 'fin' };
  var LABEL = { alors: 'Alors', faire: 'Faire', finsi: 'Fin Si', finpour: 'Fin Pour', fintantque: 'Fin Tant que', finselon: 'Fin Selon',
    jusqua: 'Jusqu\'à', fin: 'Fin', si: 'Si', sinon: 'Sinon', sinonsi: 'Sinon Si', pour: 'Pour', tantque: 'Tant que', repeter: 'Répéter', selon: 'Selon' };
  // Headings of the declaration tables carry no information of their own.
  var HEADING = /^\s*(?:t\.?\s?d\.?\s?(?:o|n\.?\s?t)\.?\s*(?:globaux|locaux|[gl]\.?)?|tableau\s+de\s+d[ée]claration.*|objets?\s*[|:,/-]?\s*(?:types?|nature).*|types?|variables?|var|constantes?)\s*:?\s*$/i;
  var QUOTES = { '"': '"', '\'': '\'', '“': '”', '«': '»' };

  function lexAlgo(text) {
    var out = [];
    text.split('\n').forEach(function (raw, index) {
      var line = index + 1, s = HEADING.test(raw) ? '' : raw.replace(/^(\s*)var(?:iables?)?\s+(?=[\p{L}_][^←(]*:)/iu, '$1'), i = 0, m;
      var push = function (t, v, extra) { out.push(Object.assign({ t: t, v: v, line: line }, extra)); };
      while (i < s.length) {
        var c = s[i], rest = s.slice(i);
        if (/\s/.test(c)) { i++; continue; }
        if (c === '#' || rest.startsWith('//')) { push('com', rest.replace(/^(?:#|\/\/)\s?/, '').trimEnd()); break; }
        if ((m = /^jusqu\s*['’`]?\s*[àa](?![\p{L}\p{N}_])/iu.exec(rest))) { push('kw', 'jusqua', { raw: m[0] }); i += m[0].length; continue; }
        if (own(QUOTES, c)) {
          var end = s.indexOf(QUOTES[c], i + 1);
          if (end < 0) fail(line, 'Il manque le guillemet ' + QUOTES[c] + ' à la fin du texte.');
          push('str', s.slice(i + 1, end)); i = end + 1; continue;
        }
        if ((m = /^\d+(?:\.\d+)?/.exec(rest))) { push('num', m[0]); i += m[0].length; continue; }
        if (ID_START.test(c)) {
          var j = i + 1; while (j < s.length && ID_PART.test(s[j])) j++;
          push('id', s.slice(i, j)); i = j; continue;
        }
        if (rest.startsWith('==')) fail(line, 'En algorithme, l’égalité s’écrit avec un seul « = ».');
        m = /^(?:\.\.\.?|…|:=|<=|>=|<>|!=)/.exec(rest);
        var op = m ? m[0] : c, alias = { '...': '..', '…': '..', ':=': '←', '<=': '≤', '>=': '≥', '<>': '≠', '!=': '≠', '×': '*', '÷': '/', '−': '-' };
        i += op.length;
        op = alias[op] || op;
        if ('..←≤≥≠+-*/=<>()[],;:@|∈'.indexOf(op) < 0 || op === '.') fail(line, 'Je ne comprends pas le signe « ' + op + ' » en algorithme.');
        push('op', op);
      }
      out.push({ t: 'nl', v: '', line: line });
    });
    out.push({ t: 'eof', v: '', line: Math.max(1, text.split('\n').length) });

    // « Fin Si », « Tant que », « Sinon Si » are one word when written on the same line.
    var merged = [];
    for (var p = 0; p < out.length; p++) {
      var tok = out[p];
      if (tok.t !== 'id') { merged.push(tok); continue; }
      var word = function (at) { var x = out[at]; return x && x.t === 'id' ? squash(x.v) : ''; };
      var a = word(p), b = word(p + 1), d = word(p + 2), kw = null, take = 0;
      if (a === 'fin' && b === 'tant' && d === 'que') { kw = 'fintantque'; take = 2; }
      else if (a === 'fin' && /^(si|pour|tantque|tq|selon|fonction|procedure|algorithme)$/.test(b)) { kw = 'fin' + b; take = 1; }
      else if (a === 'tant' && b === 'que') { kw = 'tantque'; take = 1; }
      else if (a === 'sinon' && b === 'si') { kw = 'sinonsi'; take = 1; }
      else kw = a;
      kw = own(KW_ALIAS, kw) ? KW_ALIAS[kw] : kw;
      if (own(KW, kw)) { merged.push({ t: 'kw', v: kw, raw: tok.v, line: tok.line }); p += take; }
      else merged.push(tok);
    }
    return merged;
  }

  // ── Algorithme: grammar ────────────────────────────────────────────────────────────────────────────────────────
  function parseAlgo(text) {
    var toks = lexAlgo(text), p = 0;
    var program = { main: scope(), modules: [], types: {} }, current = program.main;
    function scope() { return { vars: {}, consts: [], body: [], params: [] }; }

    function peek(n) { return toks[Math.min(p + (n || 0), toks.length - 1)]; }
    function is(v, n) { var t = peek(n); return (t.t === 'op' || t.t === 'kw') && t.v === v; }
    function isWord(w, n) { var t = peek(n); return t.t === 'id' && squash(t.v) === w; }
    function take(v) { if (!is(v)) return false; p++; return true; }
    function shown() {
      var t = peek();
      return t.t === 'nl' || t.t === 'eof' || t.t === 'com' ? 'la fin de la ligne' : '« ' + (t.t === 'str' ? '"' + t.v + '"' : own(LABEL, t.v) ? LABEL[t.v] : t.raw || t.v) + ' »';
    }
    function need(v, why) { if (!take(v)) fail(peek().line, why || 'Il manque « ' + (LABEL[v] || v) + ' » avant ' + shown() + '.'); }
    function name(what) {
      var t = peek();
      if (t.t === 'id' || (t.t === 'kw' && (t.v === 'debut' || t.v === 'fin'))) { p++; return t.raw || t.v; }
      return fail(t.line, 'Il manque ' + what + ' avant ' + shown() + '.');
    }

    // Expressions: ou < et < non < comparaison < + - < * / div mod < signe
    function expr() { var l = conj(); while (take('ou')) l = { k: 'or', l: l, r: conj() }; return l; }
    function conj() { var l = neg(); while (take('et')) l = { k: 'and', l: l, r: neg() }; return l; }
    function neg() { return take('non') ? { k: 'not', e: neg() } : cmp(); }
    function cmp() {
      var l = sum(), ops = [], es = [l];
      if (take('∈') || (isWord('dans') && ++p)) return { k: 'in', e: l, set: set() };
      while (peek().t === 'op' && '=≠≤≥<>'.indexOf(peek().v) >= 0) { ops.push(toks[p++].v); es.push(sum()); }
      return ops.length ? { k: 'cmp', ops: ops, es: es } : l;
    }
    function set() {
      if (!take('[')) return sum();
      var items = [expr()];
      if (take('..')) { var to = expr(); need(']'); return { k: 'interval', a: items[0], b: to }; }
      while (take(',')) items.push(expr());
      need(']');
      return { k: 'list', items: items };
    }
    function sum() { var l = prod(); while (is('+') || is('-')) l = bin(toks[p++].v, l, prod()); return l; }
    function prod() { var l = sign(); while (is('*') || is('/') || is('div') || is('mod')) l = bin(toks[p++].v, l, sign()); return l; }
    function sign() { if (take('-')) return { k: 'neg', e: sign() }; take('+'); return postfix(); }
    function postfix() {
      var e = atom();
      while (is('[')) { p++; e = { k: 'idx', o: e, i: expr() }; if (is(',')) fail(peek().line, 'Les matrices ne sont pas encore prises en charge : utilise un tableau à une dimension.'); need(']'); }
      return e;
    }
    function atom() {
      var t = peek(), e;
      if (t.t === 'num') { p++; return num(t.v); }
      if (t.t === 'str') { p++; return { k: 'str', v: t.v }; }
      if (take('vrai')) return { k: 'bool', v: true };
      if (take('faux')) return { k: 'bool', v: false };
      if (take('(')) { e = expr(); need(')', 'Il manque une parenthèse « ) » avant ' + shown() + '.'); return Object.assign({}, e, { paren: true }); }
      if (t.t === 'id' || is('debut') || is('fin')) {
        p++;
        if (is('(') && !(isWord('pas', 1) && is('=', 2))) return { k: 'call', n: t.v, a: args(), line: t.line };
        return id(t.raw || t.v);
      }
      return fail(t.line, 'Il manque une valeur avant ' + shown() + '.');
    }
    function args() {
      var list = [];
      need('(');
      if (take(')')) return list;
      do list.push(expr()); while (take(','));
      need(')', 'Il manque une parenthèse « ) » avant ' + shown() + '.');
      return list;
    }

    // Declarations (TDO), wherever they are written.
    var SIMPLE = { entier: 'entier', reel: 'reel', booleen: 'bool', caractere: 'car', chaine: 'chaine' };
    function typeWord(n) { var t = peek(n); return t.t === 'id' ? squash(t.v).replace(/s$/, '') : ''; }
    function type() {
      var w = typeWord(), line = peek().line;
      if (own(SIMPLE, w)) {
        p++;
        if (w === 'chaine' && isWord('de')) { p++; if (peek().t === 'num') p++; if (typeWord() === 'caractere') p++; }
        return T[SIMPLE[w]];
      }
      if (w === 'tableau') {
        p++;
        if (!isWord('de')) fail(line, 'Écris le tableau comme ceci : T : Tableau de 20 entiers');
        p++;
        var size = sum(), of = typeWord();
        if (!own(SIMPLE, of)) fail(line, 'Écris le tableau comme ceci : T : Tableau de 20 entiers (les matrices ne sont pas encore prises en charge).');
        return { k: 'tab', size: size, of: type() };
      }
      if (/^(enregistrement|fichier|matrice)$/.test(w)) fail(line, 'Le type « ' + peek().v + ' » n’est pas encore pris en charge ici.');
      if (peek().t === 'id') return { k: 'named', n: toks[p++].v, line: line };
      return fail(line, 'Il manque le type avant ' + shown() + ' (entier, réel, chaîne, caractère, booléen, tableau).');
    }
    function declaration() {
      var start = p, names = [], w;
      if (isWord('const') || isWord('constante')) { p++; constant(name('le nom de la constante')); return true; }
      while (peek().t === 'id') { names.push(toks[p++].v); if (!is(',')) break; p++; }
      if (!names.length || is(',')) { p = start; return false; }
      if (names.length === 1 && is('=') && typeWord(1) === 'tableau') { p++; program.types[squash(names[0])] = type(); return true; }
      var marked = is(':') || is('|');
      if (marked) p++;
      w = typeWord();
      if (w === 'constante' && names.length === 1) { p++; if (isWord('de')) { p++; if (isWord('valeur')) p++; } constant(names[0]); return true; }
      if (!own(SIMPLE, w) && !/^(tableau|enregistrement|fichier|matrice)$/.test(w) && !(marked && peek().t === 'id')) {
        if (marked) type();
        p = start; return false;
      }
      var declared = type();
      names.forEach(function (n) { current.vars[n] = declared; });
      return true;
    }
    function constant(n) { take('='); var line = peek().line, e = expr(); current.consts.push({ n: n, e: e, line: line }); current.vars[n] = typeOf(e, { vars: {} }, {}) || T.entier; }

    // Statements
    function gap(into) { // blank lines, separators and comments
      for (;;) {
        var t = peek();
        if (t.t === 'nl' || is(',') || is(';')) p++;
        else if (t.t === 'com') { into.push({ k: 'comment', v: t.v, line: t.line }); p++; }
        else return;
      }
    }
    function label() { // inside Selon: « 1 : », « 2, 3 : », « "a".."z" : »
      if (peek().t !== 'num' && peek().t !== 'str' && peek().t !== 'id' && !is('-') && !is('vrai') && !is('faux')) return false;
      for (var n = 0; ; n++) {
        if (is(':', n)) return true;
        var t = peek(n);
        if (!(t.t === 'num' || t.t === 'str' || t.t === 'id' || is('-', n) || is(',', n) || is('..', n) || is('vrai', n) || is('faux', n))) return false;
      }
    }
    function block(stops, opener, line, inCase) {
      var list = [];
      for (;;) {
        gap(list);
        var t = peek();
        if (t.t === 'kw' && stops.indexOf(t.v) >= 0 && !(t.v === 'fin' && startsValue())) return list;
        if (inCase && label()) return list;
        if (t.t === 'eof' || (t.t === 'kw' && /^(fin|jusqua|fonction|procedure|algorithme|sinon)/.test(t.v) && !startsValue())) {
          fail(line, 'Il manque « ' + LABEL[stops[stops.length - 1]] + ' » pour fermer « ' + opener + ' » de la ligne ' + line + '.');
        }
        statement(list);
        closed();
      }
    }
    function startsValue() { return is('←', 1) || (is('<', 1) && is('-', 2)); } // a variable named debut or fin
    function closed() {
      var t = peek();
      if (t.t === 'nl' || t.t === 'eof' || t.t === 'com' || t.t === 'kw' || is(',') || is(';')) return;
      fail(t.line, 'Je ne comprends pas ' + shown() + ' à cet endroit.');
    }

    function statement(list) {
      var t = peek(), line = t.line, s, e;
      if (declaration()) return;
      if (take('si')) {
        s = { k: 'if', branches: [], other: null, line: line };
        do {
          e = expr();
          need('alors');
          s.branches.push({ c: e, b: block(['sinonsi', 'sinon', 'finsi'], 'Si', line) });
        } while (take('sinonsi'));
        if (take('sinon')) { take(':'); s.other = block(['finsi'], 'Si', line); }
        need('finsi');
      } else if (take('pour')) {
        s = { k: 'for', v: name('le compteur'), step: 1, line: line };
        if (!(isWord('de') && ++p) && !take('←')) fail(line, 'Écris la boucle comme ceci : Pour i de 1 à n Faire');
        s.from = sum();
        if (!isWord('a') || !++p) fail(line, 'Il manque « à » : Pour i de 1 à n Faire');
        s.to = sum();
        var paren = is('(') || is('[') || is(',') ? toks[p++].v : '';
        if (isWord('pas')) {
          p++; if (!take('=') && isWord('de')) p++;
          s.step = intValue(sum());
          if (!s.step) fail(line, 'Le pas doit être un nombre entier, par exemple (Pas = -1).');
          if (paren === '(') need(')'); else if (paren === '[') need(']');
        } else if (paren) fail(line, 'Écris le pas comme ceci : (Pas = -1)');
        need('faire');
        s.b = block(['finpour'], 'Pour', line); p++;
      } else if (take('tantque')) {
        s = { k: 'while', c: expr(), line: line };
        need('faire');
        s.b = block(['fintantque'], 'Tant que', line); p++;
      } else if (take('repeter')) {
        s = { k: 'repeat', b: block(['jusqua'], 'Répéter', line), line: line }; p++;
        s.c = expr();
      } else if (take('selon')) {
        s = { k: 'case', e: expr(), cases: [], other: null, line: line };
        take('faire');
        for (var notes = []; ;) {
          gap(notes);
          if (take('finselon')) break;
          if (take('sinon')) { take(':'); s.other = block(['finselon'], 'Selon', line); p++; break; }
          if (!label()) fail(peek().t === 'eof' ? line : peek().line, peek().t === 'eof' ? 'Il manque « Fin Selon » pour fermer « Selon » de la ligne ' + line + '.' : 'Dans « Selon », écris chaque cas comme ceci : 1 : Écrire("un")');
          var labels = [];
          do { e = sign(); labels.push(take('..') ? { a: e, b: sign() } : { v: e }); } while (take(','));
          need(':');
          s.cases.push({ labels: labels, b: notes.splice(0).concat(block(['sinon', 'finselon'], 'Selon', line, true)) });
        }
      } else if (take('retourner')) {
        s = { k: 'return', e: expr(), line: line };
      } else if (t.t === 'id' || is('debut') || is('fin')) {
        var w = squash(t.v);
        if (/^(lire|ecrire)$/.test(w) && !is('(', 1)) fail(line, 'Mets des parenthèses : ' + (w === 'lire' ? 'Lire(n)' : 'Écrire("texte")'));
        if (w === 'ecrire') { p++; s = { k: 'write', a: args(), line: line }; }
        else if (w === 'lire') {
          p++;
          args().forEach(function (target) {
            if (target.k !== 'id' && target.k !== 'idx') fail(line, 'Lire attend le nom d’une variable, par exemple Lire(n).');
            list.push({ k: 'read', t: target, line: line });
          });
          return;
        } else {
          e = postfix();
          if (take('←') || (is('<') && is('-', 1) && (p += 2))) s = { k: 'assign', t: e, e: expr(), line: line };
          else if (is('=')) fail(line, 'Pour donner une valeur, utilise la flèche : ' + (e.n || 'x') + ' ← …');
          else if (e.k === 'call' || e.k === 'id') s = { k: 'call', n: e.n, a: e.a || [], bare: e.k === 'id', line: line };
          else fail(line, 'Cette ligne n’est pas complète.');
          if (s.k === 'assign' && e.k !== 'id' && e.k !== 'idx') fail(line, 'À gauche de « ← », mets une variable.');
        }
      } else fail(line, t.t === 'kw' ? '« ' + (LABEL[t.v] || t.raw) + ' » n’est pas à sa place.' : 'Je ne comprends pas ' + shown() + ' au début de la ligne.');
      list.push(s);
    }

    function moduleHead() {
      var line = peek().line, isFn = toks[p++].v === 'fonction', m = Object.assign(scope(), { isFn: isFn, line: line });
      m.name = name('le nom du module');
      if (take('(')) {
        while (!is(')')) {
          var group = [];
          do {
            var ref = take('@');
            group.push({ n: name('un paramètre'), ref: ref });
          } while (take(','));
          if (take(':')) { var t = type(); group.forEach(function (x) { x.type = t; m.vars[x.n] = t; }); }
          m.params = m.params.concat(group);
          if (!take(';') && !is(')')) { if (!take(',')) fail(line, 'Il manque une parenthèse « ) » dans l’en-tête de « ' + m.name + ' ».'); }
        }
        p++;
      }
      if (isFn && take(':')) m.ret = type();
      program.modules.push(m);
      current = m;
      return m;
    }

    for (;;) {
      gap(current === program.main ? program.main.body : []);
      var t = peek();
      if (t.t === 'eof') break;
      if (is('algorithme')) { while (peek().t !== 'nl') p++; current = program.main; }
      else if (is('fonction') || is('procedure')) {
        var m = moduleHead(), closeName = m.isFn ? 'Fonction' : 'Procédure';
        for (;;) { gap(m.body); if (!declaration()) break; closed(); }
        if (is('debut') && !startsValue()) p++;
        m.body = m.body.concat(block(['fin'], closeName + ' ' + m.name, m.line));
        p++; if (peek().t === 'id') p++;
      } else if (is('debut') && !startsValue()) { p++; current = program.main; }
      else if (is('fin') && !startsValue()) { p++; if (peek().t === 'id') p++; }
      else {
        var before = p;
        if (declaration()) closed();
        else { p = before; current = program.main; statement(program.main.body); closed(); }
      }
    }
    return resolveAlgo(program);
  }

  /** Names, predefined functions, types: everything the grammar cannot know on its own. */
  function resolveAlgo(program) {
    var modules = {}, main = program.main;
    program.modules.forEach(function (m) { modules[squash(m.name)] = m; });
    var byName = {};
    program.modules.forEach(function (m) { byName[m.name] = m; });

    function named(t) {
      if (!t || t.k !== 'named') return t;
      var found = program.types[squash(t.n)];
      return found || fail(t.line, 'Le type « ' + t.n + ' » n’existe pas (entier, réel, chaîne, caractère, booléen, tableau).');
    }
    [main].concat(program.modules).forEach(function (s) {
      Object.keys(s.vars).forEach(function (n) { s.vars[n] = named(s.vars[n]); });
      s.params.forEach(function (x) { x.type = named(x.type); });
      s.ret = named(s.ret);
    });

    function run(s) {
      var env = { vars: s.vars, up: s === main ? null : { vars: main.vars } };
      // Algorithms do not care about capitals, Python does: use the declared spelling.
      function spelling(n) {
        for (var e = env; e; e = e.up) {
          if (own(e.vars, n)) return n;
          var hits = Object.keys(e.vars).filter(function (v) { return norm(v) === norm(n); });
          if (hits.length === 1) return hits[0];
        }
        var param = s.params.filter(function (x) { return norm(x.n) === norm(n); })[0];
        return param ? param.n : n;
      }
      function value(e, want, line) {
        var out = Object.assign({}, e);
        var go = function (x, w) { return value(x, w, line); };
        switch (e.k) {
          case 'id': out.n = spelling(e.n); break;
          case 'idx': out.o = go(e.o); out.i = go(e.i); break;
          case 'neg': out.e = go(e.e, want); break;
          case 'not': out.e = go(e.e); break;
          case 'and': case 'or': out.l = go(e.l); out.r = go(e.r); break;
          case 'bin': out.l = go(e.l, want); out.r = go(e.r, want); break;
          case 'cmp':
            var real = e.es.some(function (x) { var t = x.k === 'call' ? null : typeOf(x.k === 'id' ? id(spelling(x.n)) : x, env, byName); return t && t.k === 'reel'; });
            out.es = e.es.map(function (x) { return go(x, real ? 'reel' : undefined); });
            break;
          case 'in': out.e = go(e.e); out.set = go(e.set); break;
          case 'interval': out.a = go(e.a); out.b = go(e.b); break;
          case 'list': out.items = e.items.map(function (x) { return go(x); }); break;
          case 'call':
            var m = own(modules, squash(e.n)) ? modules[squash(e.n)] : null, key = FN_BY_NAME[squash(e.n)];
            if (m) {
              if (!m.isFn) fail(line, '« ' + m.name + ' » est une procédure : elle s’appelle seule sur sa ligne.');
              return Object.assign(userCall(m, e.a, line), e.paren ? { paren: true } : {});
            }
            if (!key) fail(line, /^(lire|ecrire)$/.test(squash(e.n)) ? 'Mets « ' + e.n + ' » seul sur sa ligne.' : 'La fonction « ' + e.n + ' » n’existe pas.');
            if (e.a.length !== FN[key][1]) fail(line, FN[key][0] + ' attend ' + FN[key][1] + (FN[key][1] > 1 ? ' valeurs.' : ' valeur.'));
            out = fn(key, e.a.map(function (x) { return go(x); }));
            if (key === 'valeur') out.to = want === 'reel' || (!want && e.a[0].k === 'str' && /\./.test(e.a[0].v)) ? 'reel' : 'entier';
            if (e.paren) out.paren = true;
            break;
        }
        return out;
      }
      function userCall(m, list, line) {
        if (list.length !== m.params.length) fail(line, '« ' + m.name + ' » attend ' + m.params.length + (m.params.length > 1 ? ' valeurs.' : ' valeur.'));
        return { k: 'call', n: m.name, a: list.map(function (x, i) { var t = m.params[i].type; return value(x, t && t.k, line); }) };
      }
      function stmts(list) { list.forEach(one); }
      function one(x) {
        var t;
        switch (x.k) {
          case 'assign': x.t = value(x.t, null, x.line); t = typeOf(x.t, env, byName); x.e = value(x.e, t && t.k, x.line); break;
          case 'read':
            x.t = value(x.t, null, x.line); t = typeOf(x.t, env, byName);
            var shownName = x.t.k === 'id' ? x.t.n : x.t.o.n;
            if (!t) fail(x.line, 'Donne le type de « ' + shownName + ' » dans le TDO, par exemple  ' + shownName + (x.t.k === 'id' ? ' : entier' : ' : Tableau de 20 entiers'));
            if (t.k === 'tab') fail(x.line, 'Un tableau se lit case par case : Lire(' + shownName + '[i]) dans une boucle Pour.');
            if (t.k === 'bool') fail(x.line, 'On ne peut pas lire un booléen.');
            x.type = t.k; break;
          case 'write': x.a = x.a.map(function (e) { return value(e, undefined, x.line); }); break;
          case 'if': x.branches.forEach(function (b) { b.c = value(b.c, undefined, x.line); stmts(b.b); }); if (x.other) stmts(x.other); break;
          case 'for': x.v = spelling(x.v); x.from = value(x.from, undefined, x.line); x.to = value(x.to, undefined, x.line);
            if (x.from.k === 'str') fail(x.line, 'Le compteur de « Pour » doit être un entier.');
            stmts(x.b); break;
          case 'while': case 'repeat': x.c = value(x.c, undefined, x.line); stmts(x.b); break;
          case 'case':
            x.e = value(x.e, undefined, x.line);
            x.cases.forEach(function (c) {
              c.labels.forEach(function (l) { ['v', 'a', 'b'].forEach(function (key) { if (l[key]) l[key] = value(l[key], undefined, x.line); }); });
              stmts(c.b);
            });
            if (x.other) stmts(x.other); break;
          case 'return':
            if (s === main) fail(x.line, '« Retourner » s’utilise seulement dans une fonction.');
            if (!s.isFn) fail(x.line, 'Une procédure ne retourne rien : utilise une fonction, ou un paramètre @.');
            x.e = value(x.e, s.ret && s.ret.k, x.line); break;
          case 'call':
            var m = own(modules, squash(x.n)) ? modules[squash(x.n)] : null;
            if (!m) {
              if (x.bare) fail(x.line, 'La ligne « ' + x.n + ' » n’est pas complète.');
              fail(x.line, own(FN_BY_NAME, squash(x.n)) ? 'Garde le résultat de « ' + x.n + ' » : x ← ' + x.n + '(…)' : 'Le module « ' + x.n + ' » n’existe pas.');
            }
            if (m.isFn) fail(x.line, '« ' + m.name + ' » est une fonction : garde son résultat, par exemple x ← ' + m.name + '(…)');
            var call = userCall(m, x.a, x.line);
            x.n = call.n; x.a = call.a; x.out = [];
            m.params.forEach(function (param, i) {
              if (!param.ref || (param.type && param.type.k === 'tab')) return; // Python already shares arrays
              if (x.a[i].k !== 'id' && x.a[i].k !== 'idx') fail(x.line, 'Le paramètre @' + param.n + ' de « ' + m.name + ' » attend une variable.');
              x.out.push(x.a[i]);
            });
            break;
        }
      }
      s.params.forEach(function (x) { if (x.ref && s.isFn && !(x.type && x.type.k === 'tab')) fail(s.line, 'Une fonction ne modifie pas ses paramètres : utilise une procédure pour @' + x.n + '.'); });
      s.consts.forEach(function (c) { c.e = value(c.e, undefined, c.line); });
      Object.keys(s.vars).forEach(function (n) { if (s.vars[n].k === 'tab') s.vars[n] = Object.assign({}, s.vars[n], { size: value(s.vars[n].size, undefined, 1) }); });
      stmts(s.body);
    }
    [main].concat(program.modules).forEach(run);
    return program;
  }

  // ── Python: writing ────────────────────────────────────────────────────────────────────────────────────────────
  var PY_WORDS = ('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda ' +
    'nonlocal not or pass raise return try while with yield').split(' ');
  var PY_TAKEN = PY_WORDS.concat('int float str bool input print len range abs round ord chr array sqrt randint object'.split(' '));
  function pyName(n) {
    var s = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
    return PY_TAKEN.indexOf(s) >= 0 ? s + '_' : s;
  }
  function pyString(v) {
    var s = v.replace(/\\[\s\S]|"/g, function (m) { return m === '"' ? '\\"' : m; });
    return '"' + (/(?:^|[^\\])(?:\\\\)*\\$/.test(s) ? s + '\\' : s) + '"';
  }
  var ZERO = { entier: 'int()', reel: 'float()', bool: 'bool()', car: 'str()', chaine: 'str()' };
  var LEVEL = { or: 1, and: 2, not: 3, cmp: 4, in: 4, neg: 7 };
  function level(e) { return e.k === 'bin' ? (e.op === '+' || e.op === '-' ? 5 : 6) : LEVEL[e.k] || 9; }
  function writer(render) { // parentheses: the student's own, and those the meaning needs
    return function w(e, min) {
      var inner = render(e, w), effacer = e.k === 'fn' && e.n === 'effacer' && render.python;
      return e.paren || (effacer ? 5 : level(e)) < (min || 0) ? '(' + inner + ')' : inner;
    };
  }
  function plain(e) { return e.paren ? Object.assign({}, e, { paren: false }) : e; }

  function toPythonCode(program) {
    var uses = {}, main = program.main, out = [];
    function render(e, w) {
      var a = e.a;
      switch (e.k) {
        case 'num': return e.v;
        case 'str': return pyString(e.v);
        case 'bool': return e.v ? 'True' : 'False';
        case 'id': return pyName(e.n);
        case 'neg': return '-' + w(e.e, 7);
        case 'not': return 'not (' + w(plain(e.e)) + ')';
        case 'and': return w(e.l, 2) + ' and ' + w(e.r, 3);
        case 'or': return w(e.l, 1) + ' or ' + w(e.r, 2);
        case 'idx': return w(e.o, 9) + '[' + w(e.i) + ']';
        case 'bin': var lv = level(e); return w(e.l, lv) + ' ' + ({ div: '//', mod: '%' }[e.op] || e.op) + ' ' + w(e.r, lv + 1);
        case 'cmp': return e.es.map(function (x, i) { return (i ? ' ' + { '=': '==', '≠': '!=', '≤': '<=', '≥': '>=' , '<': '<', '>': '>' }[e.ops[i - 1]] + ' ' : '') + w(x, 5); }).join('');
        case 'in': return e.set.k === 'interval' ? w(e.set.a, 5) + ' <= ' + w(e.e, 5) + ' <= ' + w(e.set.b, 5) : w(e.e, 5) + ' in ' + w(e.set, 5);
        case 'list': return '[' + e.items.map(function (x) { return w(x); }).join(', ') + ']';
        case 'call': return pyName(e.n) + '(' + a.map(function (x) { return w(x); }).join(', ') + ')';
        case 'fn':
          switch (e.n) {
            case 'long': return 'len(' + w(a[0]) + ')';
            case 'pos': return w(a[1], 9) + '.find(' + w(a[0]) + ')';
            case 'sous': return w(a[0], 9) + '[' + w(a[1]) + ':' + w(a[2]) + ']';
            case 'effacer': return w(a[0], 9) + '[:' + w(a[1]) + '] + ' + w(a[0], 9) + '[' + w(a[2]) + ':]';
            case 'majus': return w(a[0], 9) + '.upper()';
            case 'estnum': return w(a[0], 9) + '.isdecimal()';
            case 'convch': return 'str(' + w(a[0]) + ')';
            case 'valeur': return (e.to === 'reel' ? 'float(' : 'int(') + w(a[0]) + ')';
            case 'ent': return 'int(' + w(a[0]) + ')';
            case 'arrondi': return 'round(' + w(a[0]) + ')';
            case 'racine': uses.sqrt = true; return 'sqrt(' + w(a[0]) + ')';
            case 'alea': uses.randint = true; return 'randint(' + w(a[0]) + ', ' + w(a[1]) + ')';
            default: return e.n + '(' + w(a[0]) + ')';
          }
      }
    }
    render.python = true;
    var w = writer(render);

    function scopeCode(s, indent) {
      var known = {}, lines = [], pending = [];
      var put = function (depth, text) { lines.push('    '.repeat(depth) + text); };
      s.consts.forEach(function (c) { known[c.n] = true; put(indent, pyName(c.n) + ' = ' + w(c.e)); });
      s.params.forEach(function (x) { known[x.n] = true; });
      if (s !== main) main.consts.forEach(function (c) { known[c.n] = true; });
      Object.keys(s.vars).forEach(function (n) {
        if (s.vars[n].k === 'tab' && !s.params.some(function (x) { return x.n === n; })) pending.push(n);
      });
      function arrays(all) { // a tableau exists as soon as its size is known
        pending = pending.filter(function (n) {
          var t = s.vars[n];
          if (!all && t.size.k !== 'num' && !sizeNames(t.size).every(function (x) { return known[x]; })) return true;
          uses.array = true;
          put(indent, pyName(n) + ' = array([' + ZERO[t.of.k] + '] * ' + w(t.size, 7) + (t.of.k === 'chaine' ? ', dtype = object' : '') + ')');
          return false;
        });
      }
      function sizeNames(e) { return e.k === 'id' ? [e.n] : e.k === 'bin' ? sizeNames(e.l).concat(sizeNames(e.r)) : []; }
      function mark(list) {
        each(list, function (x) {
          (x.k === 'assign' || x.k === 'read' ? [x.t] : x.k === 'call' ? x.out : []).forEach(function (t) { if (t.k === 'id') known[t.n] = true; });
        });
      }

      // A variable first seen as an @ parameter needs a value before Python can pass it.
      var seen = Object.assign({}, known), start = [];
      each(s.body, function (x) {
        if (x.k === 'call') x.out.forEach(function (t) { if (t.k === 'id' && !seen[t.n]) { seen[t.n] = true; if (lookup({ vars: s.vars }, t.n)) start.push(t.n); } });
        if ((x.k === 'assign' || x.k === 'read') && x.t.k === 'id') seen[x.t.n] = true;
      });
      if (s !== main) {
        var shared = {};
        each(s.body, function (x) {
          (x.k === 'assign' || x.k === 'read' ? [x.t] : x.k === 'call' ? x.out : []).forEach(function (t) {
            if (t.k === 'id' && !own(s.vars, t.n) && !s.params.some(function (q) { return q.n === t.n; }) && own(main.vars, t.n)) shared[t.n] = true;
          });
        });
        if (Object.keys(shared).length) put(indent, 'global ' + Object.keys(shared).map(pyName).join(', '));
      }
      arrays(false);
      start.forEach(function (n) { put(indent, pyName(n) + ' = ' + ZERO[s.vars[n].k]); });
      s.body.forEach(function (x) { stmt(x, indent, 0); mark([x]); arrays(false); });
      arrays(true);
      var refs = s.params.filter(function (x) { return x.ref && !(x.type && x.type.k === 'tab'); });
      if (refs.length) put(indent, 'return ' + refs.map(function (x) { return pyName(x.n); }).join(', '));
      return lines;

      function body(list, depth, nest) {
        list.forEach(function (x) { stmt(x, depth, nest); });
        if (!list.some(function (x) { return x.k !== 'comment'; })) put(depth, 'pass');
      }
      function stmt(x, d, nest) {
        switch (x.k) {
          case 'comment': return put(d, ('# ' + x.v).trimEnd());
          case 'assign': return put(d, w(x.t) + ' = ' + w(x.e));
          case 'read': return put(d, w(x.t) + ' = ' + ({ entier: 'int(input())', reel: 'float(input())' }[x.type] || 'input()'));
          case 'write': return put(d, 'print(' + x.a.map(function (e) { return w(e); }).join(', ') + ')');
          case 'return': return put(d, 'return ' + w(x.e));
          case 'call': return put(d, (x.out.length ? x.out.map(function (e) { return w(e); }).join(', ') + ' = ' : '') + pyName(x.n) + '(' + x.a.map(function (e) { return w(e); }).join(', ') + ')');
          case 'if':
            x.branches.forEach(function (b, i) { put(d, (i ? 'elif ' : 'if ') + w(b.c) + ' :'); body(b.b, d + 1, nest); });
            if (x.other) { put(d, 'else :'); body(x.other, d + 1, nest); }
            return;
          case 'for':
            var stop = shift(x.to, x.step > 0 ? 1 : -1);
            put(d, 'for ' + pyName(x.v) + ' in range(' + w(x.from) + ', ' + w(stop) + (x.step === 1 ? '' : ', ' + x.step) + ') :');
            return body(x.b, d + 1, nest);
          case 'while': put(d, 'while ' + w(x.c) + ' :'); return body(x.b, d + 1, nest);
          case 'repeat':
            if (nest > 4) fail(x.line, 'Il y a trop de « Répéter » les uns dans les autres.');
            x.b.forEach(function (y) { stmt(y, d, nest + 1); });
            put(d, 'while not (' + w(plain(x.c)) + ') :');
            return body(x.b, d + 1, nest + 1);
          case 'case':
            put(d, 'match ' + w(x.e) + ' :');
            x.cases.forEach(function (c) {
              var literal = c.labels.every(function (l) { return l.v && l.v.k !== 'id'; });
              put(d + 1, 'case ' + (literal ? c.labels.map(function (l) { return w(l.v); }).join(' | ') : '_ if ' + c.labels.map(function (l) {
                return l.v ? w(x.e, 5) + ' == ' + w(l.v, 5) : w(l.a, 5) + ' <= ' + w(x.e, 5) + ' <= ' + w(l.b, 5);
              }).join(' or ')) + ' :');
              body(c.b, d + 2, nest);
            });
            if (x.other) { put(d + 1, 'case _ :'); body(x.other, d + 2, nest); }
            if (!x.cases.length && !x.other) { put(d + 1, 'case _ :'); put(d + 2, 'pass'); }
        }
      }
    }

    program.modules.forEach(function (m) {
      var code = scopeCode(m, 1);
      out.push('def ' + pyName(m.name) + '(' + m.params.map(function (x) { return pyName(x.n); }).join(', ') + ') :');
      out = out.concat(code.some(function (l) { return !/^\s*#/.test(l); }) ? code : code.concat('    pass'), '');
    });
    out = out.concat(scopeCode(main, 0));
    var imports = [uses.array && 'from numpy import array', uses.sqrt && 'from math import sqrt', uses.randint && 'from random import randint'].filter(Boolean);
    return imports.concat(imports.length && out.length ? [''] : [], out).join('\n').trimEnd();
  }

  // ── Python: words ──────────────────────────────────────────────────────────────────────────────────────────────
  function lexPython(text) {
    var out = [], lines = text.replace(/\t/g, '    ').split('\n'), stack = [0], depth = 0, joined = false, line = 0;
    lines.forEach(function (s, index) {
      line = index + 1;
      var i = 0, m, fresh = depth === 0 && !joined;
      joined = false;
      if (/^\s*$/.test(s)) return;
      var indent = /^ */.exec(s)[0].length;
      if (fresh && s[indent] !== '#') {
        if (indent > stack[stack.length - 1]) { stack.push(indent); out.push({ t: 'in', v: '', line: line }); }
        while (indent < stack[stack.length - 1]) { stack.pop(); out.push({ t: 'out', v: '', line: line }); }
        if (indent !== stack[stack.length - 1]) fail(line, 'L’indentation de cette ligne ne correspond à aucun bloc.');
      }
      i = indent;
      while (i < s.length) {
        var c = s[i], rest = s.slice(i);
        if (c === ' ' || c === '\r') { i++; continue; }
        if (c === '#') { if (depth === 0) out.push({ t: 'com', v: rest.replace(/^#+\s?/, '').trimEnd(), line: line, alone: i === indent }); break; }
        if (c === '\\' && /^\\\s*$/.test(rest)) { joined = true; break; }
        if (/^(?:[rbfu]{1,2})["']/i.test(rest)) fail(line, 'Les textes f"…" n’ont pas d’équivalent : écris print("a", x).');
        if (/^("""|''')/.test(rest)) {
          var close = rest.indexOf(rest.slice(0, 3), 3);
          if (close < 0) fail(line, 'Les textes sur plusieurs lignes n’ont pas d’équivalent : utilise # pour un commentaire.');
          out.push({ t: 'com', v: rest.slice(3, close).trim(), line: line, alone: true }); i += close + 3; continue;
        }
        if (c === '"' || c === '\'') {
          m = (c === '"' ? /^"((?:\\.|[^"\\])*)"/ : /^'((?:\\.|[^'\\])*)'/).exec(rest);
          if (!m) fail(line, 'Il manque le guillemet ' + c + ' à la fin du texte.');
          out.push({ t: 'str', v: m[1].replace(/\\(["'])/g, '$1'), line: line }); i += m[0].length; continue;
        }
        if ((m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(rest))) { out.push({ t: 'num', v: m[0].replace(/\.$/, '.0').replace(/^\./, '0.'), line: line }); i += m[0].length; continue; }
        if (ID_START.test(c)) { var j = i + 1; while (j < s.length && ID_PART.test(s[j])) j++; out.push({ t: 'id', v: s.slice(i, j), line: line }); i = j; continue; }
        m = /^(?:\*\*=|\/\/=|\*\*|\/\/|->|:=|[+\-*/%]=|[=!<>]=|[+\-*/%=<>()[\]{},:;.|&^~@])/.exec(rest);
        if (!m) fail(line, 'Je ne comprends pas le signe « ' + c + ' ».');
        if ('([{'.indexOf(m[0]) >= 0) depth++;
        if (')]}'.indexOf(m[0]) >= 0) depth = Math.max(0, depth - 1);
        out.push({ t: 'op', v: m[0], line: line }); i += m[0].length;
      }
      if (depth === 0 && !joined) out.push({ t: 'nl', v: '', line: line });
    });
    if (depth) fail(line, 'Il manque une parenthèse ou un crochet fermant.');
    while (stack.pop() > 0) out.push({ t: 'out', v: '', line: line });
    out.push({ t: 'eof', v: '', line: Math.max(1, line) });
    return out;
  }

  // ── Python: grammar ────────────────────────────────────────────────────────────────────────────────────────────
  var PY_TYPES = { int: 'entier', float: 'reel', str: 'chaine', bool: 'bool' };
  function parsePython(text) {
    var toks = lexPython(text), p = 0, defs = {}, alias = {}, shared = {};
    toks.forEach(function (t, i) { if (t.t === 'id' && t.v === 'def' && toks[i + 1]) defs[toks[i + 1].v] = true; });
    var program = { main: { vars: {}, consts: [], params: [], body: [] }, modules: [] };
    function peek(n) { return toks[Math.min(p + (n || 0), toks.length - 1)]; }
    function is(v, n) { var t = peek(n); return (t.t === 'op' || t.t === 'id') && t.v === v; }
    function take(v) { if (!is(v)) return false; p++; return true; }
    function shown() { var t = peek(); return /^(nl|eof|in|out|com)$/.test(t.t) ? 'la fin de la ligne' : '« ' + (t.t === 'str' ? '"' + t.v + '"' : t.v) + ' »'; }
    function need(v) { if (!take(v)) fail(peek().line, 'Il manque « ' + v + ' » avant ' + shown() + '.'); }
    function name() { var t = peek(); if (t.t !== 'id' || PY_WORDS.indexOf(t.v) >= 0) fail(t.line, 'Il manque un nom avant ' + shown() + '.'); p++; return t.v; }

    function expr() {
      if (is('lambda')) fail(peek().line, '« lambda » n’a pas d’équivalent en algorithme.');
      var l = conj(); while (take('or')) l = { k: 'or', l: l, r: conj() };
      if (is('if')) fail(peek().line, 'Écris le « if » sur plusieurs lignes pour le traduire.');
      return l;
    }
    function conj() { var l = neg(); while (take('and')) l = { k: 'and', l: l, r: neg() }; return l; }
    function neg() { return take('not') ? { k: 'not', e: neg() } : cmp(); }
    function cmp() {
      var l = sum(), ops = [], es = [l], map = { '==': '=', '!=': '≠', '<=': '≤', '>=': '≥', '<': '<', '>': '>' };
      if (is('in') || (is('not') && is('in', 1))) {
        var out = take('not'); p++;
        var set = sum(), e = { k: 'in', e: l, set: set };
        if (set.k === 'range') e.set = { k: 'interval', a: set.a, b: shift(set.b, -1) };
        return out ? { k: 'not', e: e } : e;
      }
      while (peek().t === 'op' && own(map, peek().v)) { ops.push(map[toks[p++].v]); es.push(sum()); }
      if (is('is')) fail(peek().line, 'Utilise == à la place de « is ».');
      return ops.length ? { k: 'cmp', ops: ops, es: es } : l;
    }
    function sum() {
      var l = prod();
      while (is('+') || is('-')) {
        var op = toks[p++].v, r = prod();
        l = op === '+' && l.k === 'slice' && r.k === 'slice' && !l.a && l.b && r.a && !r.b && same(l.o, r.o) ? fn('effacer', [l.o, l.b, r.a]) : bin(op, l, r);
      }
      return l;
    }
    function prod() {
      var l = sign(), map = { '*': '*', '/': '/', '//': 'div', '%': 'mod' };
      while (peek().t === 'op' && own(map, peek().v)) {
        if (peek().v === '%' && l.k === 'str') fail(peek().line, 'Le format "…" % x n’a pas d’équivalent : écris print("a", x).');
        l = bin(map[toks[p++].v], l, sign());
      }
      return l;
    }
    function sign() { if (take('-')) return { k: 'neg', e: sign() }; take('+'); var e = postfix(); if (is('**')) fail(peek().line, 'La puissance ** n’a pas d’équivalent en algorithme : écris x * x, ou une boucle.'); return e; }
    function postfix() {
      var t = peek(), e = atom();
      for (;;) {
        var line = peek().line;
        if (take('[')) {
          var a = is(':') ? null : expr();
          if (take(':')) {
            var b = is(']') ? null : expr();
            if (is(':')) fail(line, 'Une tranche avec un pas [a:b:c] n’a pas d’équivalent.');
            e = { k: 'slice', o: e, a: a, b: b };
          } else {
            if (is(',')) fail(line, 'Les matrices ne sont pas encore prises en charge.');
            if (a.k === 'neg' && a.e.k === 'num') a = bin('-', fn('long', [e]), a.e);
            e = { k: 'idx', o: e, i: a };
          }
          need(']');
        } else if (take('.')) {
          var method = name();
          if (e.k === 'id' && own(alias, e.n)) { e = { k: 'id', n: method }; t = { t: 'id', v: method, line: line }; if (method === 'pi') fail(line, 'Écris la valeur de pi : 3.14'); continue; }
          var given = call(line).a, known = { find: ['pos', 1], upper: ['majus', 0], isdecimal: ['estnum', 0], isdigit: ['estnum', 0], isnumeric: ['estnum', 0] }[method];
          if (!known || known[1] !== given.length) fail(line, method === 'append' ? '« append » n’a pas d’équivalent : un tableau garde la même taille.' : '« .' + method + '() » n’a pas d’équivalent en algorithme.');
          e = fn(known[0], given.concat(e));
        } else if (is('(') && e.k === 'id') e = builtin(e.n, call(line), line);
        else return e;
      }
    }
    function call() {
      var a = [], named = {};
      need('(');
      while (!is(')')) {
        if (peek().t === 'id' && is('=', 1)) { var key = toks[p].v; p += 2; named[key] = expr(); } else a.push(expr());
        if (is('for')) fail(peek().line, 'Écris cette boucle « for » sur plusieurs lignes pour la traduire.');
        if (!take(',')) break;
      }
      need(')');
      return { a: a, named: named };
    }
    function builtin(n, given, line) {
      var a = given.a, one = { len: 'long', str: 'convch', ord: 'ord', chr: 'chr', abs: 'abs', sqrt: 'racine' };
      if (own(defs, n)) return { k: 'call', n: n, a: a, line: line };
      if (own(PY_TYPES, n) && !a.length) return { k: 'zero', to: PY_TYPES[n] };
      if (n === 'input') return { k: 'input', to: 'chaine', prompt: a[0] || null, line: line };
      if ((n === 'int' || n === 'float') && a.length === 1) return a[0].k === 'input' ? Object.assign({}, a[0], { to: PY_TYPES[n] }) : { k: 'conv', to: PY_TYPES[n], a: a[0] };
      if (n === 'str' && a.length === 1 && a[0].k === 'input') return a[0];
      if (own(one, n) && a.length === 1) return fn(one[n], a);
      if (n === 'round') { if (a.length === 1) return fn('arrondi', a); fail(line, 'round(x, 2) n’a pas d’équivalent : Arrondi donne un entier.'); }
      if (n === 'randint' && a.length === 2) return fn('alea', a);
      if (n === 'range' && a.length <= 2 && a.length) return { k: 'range', a: a.length === 2 ? a[0] : num(0), b: a[a.length - 1] };
      if (n === 'array' && a.length === 1) return a[0];
      return fail(line, n === 'print' ? 'Mets print(…) seul sur sa ligne.' : /^(max|min|sum|sorted)$/.test(n) ? '« ' + n + ' » n’existe pas en algorithme : écris une boucle.' : 'La fonction « ' + n + ' » n’a pas d’équivalent en algorithme.');
    }
    function atom() {
      var t = peek(), e;
      if (t.t === 'num') { p++; return num(t.v); }
      if (t.t === 'str') { p++; e = { k: 'str', v: t.v }; while (peek().t === 'str') e.v += toks[p++].v; return e; }
      if (take('True')) return { k: 'bool', v: true };
      if (take('False')) return { k: 'bool', v: false };
      if (take('(')) { e = expr(); if (is(',')) fail(t.line, 'Les tuples (a, b) n’ont pas d’équivalent en algorithme.'); need(')'); return Object.assign({}, e, { paren: true }); }
      if (take('[')) {
        e = { k: 'list', items: [] };
        while (!is(']')) { e.items.push(expr()); if (is('for')) fail(t.line, 'Écris cette boucle « for » sur plusieurs lignes pour la traduire.'); if (!take(',')) break; }
        need(']');
        return e;
      }
      if (is('{')) fail(t.line, 'Les dictionnaires et les ensembles n’ont pas d’équivalent en algorithme.');
      if (t.t === 'id' && PY_WORDS.indexOf(t.v) < 0) { p++; return id(t.v); }
      return fail(t.line, 'Il manque une valeur avant ' + shown() + '.');
    }

    function suite() {
      var line = peek().line, list = [];
      need(':');
      if (peek().t !== 'nl' && peek().t !== 'com') { simple(list); return list; }
      while (peek().t === 'nl' || peek().t === 'com') { if (peek().t === 'com') list.push(note()); else p++; }
      if (peek().t !== 'in') fail(line, 'Il manque une ligne décalée (4 espaces) après « : ».');
      p++;
      while (peek().t !== 'out' && peek().t !== 'eof') statement(list, false);
      if (peek().t === 'out') p++;
      return list;
    }
    function note() { var t = toks[p++]; return { k: 'comment', v: t.v, line: t.line }; }
    function simple(list) {
      do { if (/^(nl|com|eof)$/.test(peek().t)) break; small(list); } while (take(';'));
      if (peek().t === 'com') list.push(note());
      if (peek().t === 'nl') p++; else if (peek().t !== 'eof' && peek().t !== 'out') fail(peek().line, 'Je ne comprends pas ' + shown() + ' à cet endroit.');
    }
    function small(list) {
      var t = peek(), line = t.line;
      if (take('pass')) return;
      if (take('global')) { do shared[name()] = true; while (take(',')); return; }
      if (take('break')) { list.push({ k: 'break', line: line }); return; }
      if (is('import') || is('from')) return imports();
      if (take('return')) {
        if (/^(nl|com|eof|out)$/.test(peek().t)) fail(line, '« return » seul n’a pas d’équivalent.');
        var items = [expr()]; while (take(',')) items.push(expr());
        list.push({ k: 'return', e: items.length > 1 ? { k: 'tuple', items: items } : items[0], line: line }); return;
      }
      if (/^(continue|try|with|class|raise|assert|del|except|finally|async|yield|nonlocal|elif|else|case)$/.test(t.v) && t.t === 'id' && !is('=', 1)) fail(line, /^(elif|else)$/.test(t.v) ? '« ' + t.v + ' » doit suivre un « if », avec la même indentation.' : '« ' + t.v + ' » n’a pas d’équivalent en algorithme.');
      if (is('print') && is('(', 1)) { p++; list.push({ k: 'write', a: call().a, line: line }); return; }
      var targets = [postfix()];
      while (take(',')) targets.push(postfix());
      var op = peek();
      if (op.t === 'op' && /^(\+|-|\*|\/|\/\/|%)=$/.test(op.v) && targets.length === 1) {
        p++;
        var map = { '//=': 'div', '%=': 'mod' };
        list.push({ k: 'assign', t: lvalue(targets[0], line), e: bin(map[op.v] || op.v[0], targets[0], expr()), line: line }); return;
      }
      if (targets.length === 1 && targets[0].k === 'id' && is(':') && own(PY_TYPES, peek(1).v)) p += 2; // n: int = 5
      if (take('=')) {
        var e = expr();
        if (is('=') ) fail(line, 'Écris une seule affectation par ligne.');
        if (targets.length > 1) {
          if (is(',') || e.k !== 'call') fail(line, 'Écris une seule affectation par ligne (pour permuter, utilise une variable aux).');
          list.push({ k: 'multi', ts: targets, e: e, line: line }); return;
        }
        if (is(',')) fail(line, 'Écris une seule affectation par ligne.');
        list.push({ k: 'assign', t: lvalue(targets[0], line), e: e, line: line }); return;
      }
      if (targets.length === 1 && targets[0].k === 'call') { list.push({ k: 'call', n: targets[0].n, a: targets[0].a, line: line }); return; }
      fail(line, 'Cette ligne n’est pas complète.');
    }
    function lvalue(e, line) { if (e.k !== 'id' && e.k !== 'idx') fail(line, 'À gauche de « = », mets une variable.'); return e; }
    function imports() {
      var line = peek().line, from = is('from'), lib;
      p++; lib = name(); while (take('.')) name();
      if (!/^(numpy|math|random)$/.test(lib)) fail(line, 'Le module « ' + lib + ' » n’a pas d’équivalent en algorithme.');
      if (from) { need('import'); while (!/^(nl|com|eof)$/.test(peek().t) && !is(';')) p++; }
      else alias[take('as') ? name() : lib] = true;
    }
    function statement(list, top) {
      var t = peek(), line = t.line, s, e;
      if (t.t === 'nl') { p++; return; }
      if (t.t === 'com') { list.push(note()); return; }
      if (t.t === 'in') fail(line, 'Cette ligne est trop décalée à droite.');
      if (is('def')) {
        if (!top) fail(line, 'Une fonction dans une fonction n’a pas d’équivalent.');
        p++;
        var m = { name: name(), params: [], vars: {}, consts: [], line: line };
        need('(');
        while (!is(')')) {
          var param = { n: name() };
          if (take(':')) { var hint = PY_TYPES[name()]; if (hint) { param.type = T[hint]; m.vars[param.n] = T[hint]; } }
          if (is('=')) fail(line, 'Un paramètre avec une valeur par défaut n’a pas d’équivalent.');
          m.params.push(param); if (!take(',')) break;
        }
        need(')');
        if (take('->')) { var ret = PY_TYPES[peek().v]; p++; if (ret) m.ret = T[ret]; }
        shared = m.shared = {};
        m.body = suite();
        program.modules.push(m);
      } else if (take('if')) {
        s = { k: 'if', branches: [], other: null, line: line };
        do { e = expr(); s.branches.push({ c: e, b: suite() }); } while (take('elif'));
        if (take('else')) s.other = suite();
        list.push(s);
      } else if (take('while')) {
        e = expr(); list.push({ k: 'while', c: e, b: suite(), line: line });
      } else if (take('for')) {
        var v = name(); need('in');
        if (!is('range')) fail(line, 'Pour traduire cette boucle, écris-la avec range : for ' + v + ' in range(len(ch)) :');
        p++;
        var r = call().a, step = r.length === 3 ? intValue(r[2]) : 1;
        if (!r.length || r.length > 3 || !step) fail(line, 'Le pas de range doit être un nombre entier.');
        list.push({ k: 'for', v: v, from: r.length > 1 ? r[0] : num(0), to: shift(r[r.length > 1 ? 1 : 0], step > 0 ? -1 : 1), step: step, b: suite(), line: line });
      } else if (is('match') && !is('=', 1) && !is('[', 1) && !is('.', 1) && !is(',', 1)) {
        p++; list.push(match(line));
      } else simple(list);
    }
    function match(line) {
      var s = { k: 'case', e: expr(), cases: [], other: null, line: line }, notes = [];
      need(':');
      while (peek().t === 'nl' || peek().t === 'com') { if (peek().t === 'com') notes.push(note()); else p++; }
      if (peek().t !== 'in') fail(line, 'Il manque les « case » après « match ».');
      p++;
      while (peek().t !== 'out' && peek().t !== 'eof') {
        if (peek().t === 'nl') { p++; continue; }
        if (peek().t === 'com') { notes.push(note()); continue; }
        var at = peek().line, labels = [];
        need('case');
        if (take('_')) {
          if (take('if')) labels = guard(expr(), s.e, at);
          else { s.other = suite(); continue; }
        } else {
          do { var e = sign(); if (e.k === 'id') fail(at, 'Après « case », mets une valeur.'); labels.push({ v: e }); } while (take('|'));
          if (is('if')) fail(at, 'Un « case » avec « if » n’a pas d’équivalent.');
        }
        s.cases.push({ labels: labels, b: notes.splice(0).concat(suite()) });
      }
      if (peek().t === 'out') p++;
      return s;
    }
    function guard(e, subject, line) { // the form written for « 5..9 » and for constants
      if (e.k === 'or') return guard(e.l, subject, line).concat(guard(e.r, subject, line));
      if (e.k === 'cmp' && e.ops.length === 1 && e.ops[0] === '=' && same(e.es[0], subject)) return [{ v: e.es[1] }];
      if (e.k === 'cmp' && e.ops.join() === '≤,≤' && same(e.es[1], subject)) return [{ a: e.es[0], b: e.es[2] }];
      return fail(line, 'Ce « case _ if » n’a pas d’équivalent.');
    }

    while (peek().t !== 'eof') statement(program.main.body, true);
    return resolvePython(program);
  }

  /** From Python habits to algorithm structures: Répéter, Lire, tableaux, @ parameters, types of the TDO. */
  function resolvePython(program) {
    var main = program.main, scopes = [main].concat(program.modules), byName = {};
    program.modules.forEach(function (m) { byName[m.name] = m; });

    function loops(list) {
      var out = [];
      list.forEach(function (s) {
        if (s.k === 'if') { s.branches.forEach(function (b) { b.b = loops(b.b); }); if (s.other) s.other = loops(s.other); }
        else if (s.k === 'case') { s.cases.forEach(function (c) { c.b = loops(c.b); }); if (s.other) s.other = loops(s.other); }
        else if (s.b) s.b = loops(s.b);
        if (s.k === 'while' && s.c.k === 'not' && s.b.length && out.length >= s.b.length && same(out.slice(-s.b.length), s.b)) {
          out.splice(-s.b.length); s = { k: 'repeat', b: s.b, c: plain(s.c.e), line: s.line };
        } else if (s.k === 'while' && s.c.k === 'bool' && s.c.v) {
          var last = s.b[s.b.length - 1];
          if (last && last.k === 'if' && last.branches.length === 1 && !last.other && last.branches[0].b.length === 1 && last.branches[0].b[0].k === 'break') {
            s = { k: 'repeat', b: s.b.slice(0, -1), c: last.branches[0].c, line: s.line };
          }
        }
        out.push(s);
      });
      return out;
    }
    scopes.forEach(function (s) { s.body = loops(s.body); });

    // def p(n) … return n, always called as n = p(n), is a procedure with @n.
    program.modules.forEach(function (m) {
      var returns = [], last = m.body[m.body.length - 1];
      each(m.body, function (s) { if (s.k === 'return') returns.push(s); });
      m.isFn = returns.length > 0;
      if (returns.length !== 1 || returns[0] !== last) return;
      var names = last.e.k === 'tuple' ? last.e.items : [last.e];
      var at = names.map(function (e) { return e.k === 'id' ? m.params.findIndex(function (x) { return x.n === e.n; }) : -1; });
      if (at.some(function (i) { return i < 0; })) return;
      var uses = [], ok = true;
      scopes.forEach(function (s) {
        each(s.body, function (x) {
          var ts = x.k === 'assign' ? [x.t] : x.k === 'multi' ? x.ts : null, direct = ts && x.e.k === 'call' && x.e.n === m.name;
          if (direct && ts.length === at.length && ts.every(function (t, i) { return x.e.a[at[i]] && same(t, x.e.a[at[i]]); })) uses.push(x);
          else if (JSON.stringify(Object.assign({}, x, { b: 0, branches: x.branches && x.branches.map(function (b) { return b.c; }), cases: 0, other: 0 })).indexOf('"k":"call","n":' + JSON.stringify(m.name)) >= 0) ok = false;
        });
      });
      if (!ok || !uses.length) return;
      m.isFn = false; m.body.pop();
      at.forEach(function (i) { m.params[i].ref = true; });
      uses.forEach(function (x) { var e = x.e; delete x.t; delete x.ts; delete x.e; x.k = 'call'; x.n = e.n; x.a = e.a; });
    });

    // Tableaux: T = array([int()] * 20), T = [0] * n, T = [12, 15, 9]
    function element(e) {
      if (e.k === 'zero') return T[e.to];
      if (e.k === 'id' && own(PY_TYPES, e.n)) return T[PY_TYPES[e.n]];
      return typeOf(e, { vars: {} }, {});
    }
    scopes.forEach(function (s) {
      (function arrays(list) {
        for (var i = 0; i < list.length; i++) {
          var x = list[i];
          bodies(x).forEach(arrays);
          if (x.k !== 'assign' || x.t.k !== 'id') continue;
          var e = x.e, of;
          if (e.k === 'bin' && e.op === '*' && e.l.k === 'list' && e.l.items.length === 1 && (of = element(e.l.items[0])) && of.k !== 'tab') {
            s.vars[x.t.n] = { k: 'tab', size: plain(e.r), of: of }; list.splice(i--, 1);
          } else if (e.k === 'list') {
            of = e.items.length ? element(e.items[0]) : null;
            if (!of) fail(x.line, e.items.length ? 'Les listes de listes ne sont pas encore prises en charge.' : 'Une liste vide n’a pas d’équivalent : écris T = array([int()] * 20)');
            if (e.items.some(function (y) { var t = element(y); return t && t.k === 'reel'; })) of = T.reel;
            s.vars[x.t.n] = { k: 'tab', size: num(e.items.length), of: of };
            var cells = e.items.map(function (y, n) { return { k: 'assign', t: { k: 'idx', o: x.t, i: num(n) }, e: y, line: x.line }; });
            list.splice.apply(list, [i, 1].concat(cells)); i += cells.length - 1;
          }
        }
      })(s.body);
    });

    // Types: a few passes, so that calls inform parameters and results inform callers.
    function join(a, b) {
      if (!a || !b) return a || b;
      if (a.k === 'entier' && b.k === 'reel') return b;
      if (a.k === 'car' && b.k === 'chaine') return b;
      return a;
    }
    function env(s) { return { vars: s.vars, up: s === main ? null : { vars: main.vars } }; }
    function learn(s, n, t) { if (s.shared && own(s.shared, n)) s = main; t = join(s.vars[n], t); if (t) s.vars[n] = t; }
    function calls(e, visit) {
      if (!e || typeof e !== 'object') return;
      if (Array.isArray(e)) { e.forEach(function (x) { calls(x, visit); }); return; }
      if (e.k === 'call' && own(byName, e.n)) visit(e);
      Object.keys(e).forEach(function (key) { if (typeof e[key] === 'object') calls(e[key], visit); });
    }
    for (var pass = 0; pass < 4; pass++) {
      scopes.forEach(function (s) {
        var here = env(s);
        each(s.body, function (x) {
          if (x.k === 'assign' && x.t.k === 'id') learn(s, x.t.n, typeOf(x.e, here, byName));
          if (x.k === 'assign' && x.t.k === 'idx' && x.t.o.k === 'id') {
            var arr = lookup(here, x.t.o.n), cell = typeOf(x.e, here, byName);
            if (arr && arr.k === 'tab') arr.of = join(arr.of, cell);
          }
          if (x.k === 'for') learn(s, x.v, T.entier);
          if (x.k === 'return') s.ret = join(s.ret, typeOf(x.e, here, byName));
        });
        calls(s.body, function (c) {
          var m = byName[c.n];
          c.a.forEach(function (a, i) { if (m.params[i]) { learn(m, m.params[i].n, typeOf(a, here, byName)); m.params[i].type = m.vars[m.params[i].n]; } });
        });
      });
    }

    // Last forms that exist only in Python.
    scopes.forEach(function (s) {
      var here = env(s);
      function value(e, line) {
        if (!e || typeof e !== 'object') return e;
        if (Array.isArray(e)) return e.map(function (x) { return value(x, line); });
        var t;
        switch (e.k) {
          case 'input': return fail(line, 'Mets input() seul : n = int(input())');
          case 'zero': return { entier: num(0), reel: num('0.0'), chaine: { k: 'str', v: '' }, bool: { k: 'bool', v: false } }[e.to];
          case 'range': return fail(line, '« range » s’utilise avec « for ».');
          case 'tuple': return fail(line, 'Une fonction retourne une seule valeur en algorithme.');
          case 'list': if (!e.inSet) fail(line, 'Une liste s’écrit seule : T = [1, 2, 3]'); return { k: 'list', items: value(e.items, line) };
          case 'in': return Object.assign({}, e, { e: value(e.e, line), set: value(e.set.k === 'list' ? Object.assign({ inSet: true }, e.set) : e.set, line) });
          case 'slice': var o = value(e.o, line); return fn('sous', [o, e.a ? value(e.a, line) : num(0), e.b ? value(e.b, line) : fn('long', [o])]);
          case 'conv':
            t = typeOf(e.a, here, byName);
            var inner = value(e.a, line);
            if (t && !isText(t)) return e.to === 'entier' ? fn('ent', [inner]) : inner;
            return Object.assign(fn('valeur', [inner]), { to: e.to });
          case 'call':
            if (byName[e.n].params.length !== e.a.length) fail(line, '« ' + e.n + ' » attend ' + byName[e.n].params.length + ' valeur(s).');
            if (!byName[e.n].isFn) fail(line, '« ' + e.n + ' » ne retourne rien : appelle-la seule sur sa ligne.');
        }
        var out = {};
        Object.keys(e).forEach(function (key) { out[key] = typeof e[key] === 'object' ? value(e[key], line) : e[key]; });
        return out;
      }
      s.body = (function walk(list) {
        var out = [];
        list.forEach(function (x) {
          var line = x.line;
          switch (x.k) {
            case 'break': return fail(line, '« break » n’a pas d’équivalent : mets la condition dans « while ».');
            case 'multi': return fail(line, 'Écris une seule affectation par ligne.');
            case 'assign':
              if (x.e.k === 'input') {
                if (x.e.prompt) out.push({ k: 'write', a: [value(x.e.prompt, line)], line: line });
                out.push({ k: 'read', t: value(x.t, line), type: x.e.to, line: line }); return;
              }
              x.t = value(x.t, line); x.e = value(x.e, line); break;
            case 'write': x.a = value(x.a, line); break;
            case 'return': if (s === main) fail(line, '« return » s’utilise seulement dans une fonction.'); x.e = value(x.e, line); break;
            case 'call':
              if (byName[x.n].isFn) fail(line, '« ' + x.n + ' » retourne une valeur : garde-la, par exemple x = ' + x.n + '(…)');
              if (byName[x.n].params.length !== x.a.length) fail(line, '« ' + x.n + ' » attend ' + byName[x.n].params.length + ' valeur(s).');
              x.a = value(x.a, line); break;
            case 'if': x.branches.forEach(function (b) { b.c = value(b.c, line); b.b = walk(b.b); }); if (x.other) x.other = walk(x.other); break;
            case 'for': x.from = value(x.from, line); x.to = value(x.to, line); x.b = walk(x.b); break;
            case 'while': case 'repeat': x.c = value(x.c, line); x.b = walk(x.b); break;
            case 'case': x.e = value(x.e, line); x.cases.forEach(function (c) { c.labels = value(c.labels, line); c.b = walk(c.b); }); if (x.other) x.other = walk(x.other); break;
          }
          out.push(x);
        });
        return out;
      })(s.body);
    });
    return program;
  }

  // ── Algorithme: writing ────────────────────────────────────────────────────────────────────────────────────────
  var ALGO_TYPES = { entier: 'entier', reel: 'réel', bool: 'booléen', car: 'caractère', chaine: 'chaîne' };
  function algoName(n) { return own(KW, squash(n)) && !/^(debut|fin)$/.test(squash(n)) ? n + '1' : n; }
  function toAlgoCode(program) {
    var out = [], main = program.main;
    var w = writer(function (e, w) {
      switch (e.k) {
        case 'num': return e.v;
        case 'str': return e.v.indexOf('"') < 0 ? '"' + e.v + '"' : '\'' + e.v.replace(/'/g, '’') + '\'';
        case 'bool': return e.v ? 'Vrai' : 'Faux';
        case 'id': return algoName(e.n);
        case 'neg': return '-' + w(e.e, 7);
        case 'not': return 'non (' + w(plain(e.e)) + ')';
        case 'and': return w(e.l, 2) + ' et ' + w(e.r, 3);
        case 'or': return w(e.l, 1) + ' ou ' + w(e.r, 2);
        case 'idx': return w(e.o, 9) + '[' + w(e.i) + ']';
        case 'bin': return w(e.l, level(e)) + ' ' + e.op + ' ' + w(e.r, level(e) + 1);
        case 'cmp': return e.es.map(function (x, i) { return (i ? ' ' + e.ops[i - 1] + ' ' : '') + w(x, 5); }).join('');
        case 'in': return w(e.e, 5) + ' ∈ ' + w(e.set, 5);
        case 'interval': return '[' + w(e.a) + '..' + w(e.b) + ']';
        case 'list': return '[' + e.items.map(function (x) { return w(x); }).join(', ') + ']';
        case 'fn': return FN[e.n][0] + '(' + e.a.map(function (x) { return w(x); }).join(', ') + ')';
        case 'call': return algoName(e.n) + '(' + e.a.map(function (x) { return w(x); }).join(', ') + ')';
      }
    });
    function typeText(t) { return t.k === 'tab' ? 'Tableau de ' + w(t.size, 7) + ' ' + (t.of.k === 'chaine' ? 'chaînes' : ALGO_TYPES[t.of.k] + 's') : ALGO_TYPES[t.k]; }
    function put(d, text) { out.push('    '.repeat(d) + text); }
    function body(list, d) { list.forEach(function (x) { stmt(x, d); }); }
    function stmt(x, d) {
      switch (x.k) {
        case 'comment': return put(d, ('# ' + x.v).trimEnd());
        case 'assign': return put(d, w(x.t) + ' ← ' + w(x.e));
        case 'read': return put(d, 'Lire(' + w(x.t) + ')');
        case 'write': return put(d, 'Écrire(' + x.a.map(function (e) { return w(e); }).join(', ') + ')');
        case 'return': return put(d, 'Retourner ' + w(x.e));
        case 'call': return put(d, w({ k: 'call', n: x.n, a: x.a }));
        case 'if':
          x.branches.forEach(function (b, i) { put(d, (i ? 'Sinon Si ' : 'Si ') + w(b.c) + ' Alors'); body(b.b, d + 1); });
          if (x.other) { put(d, 'Sinon'); body(x.other, d + 1); }
          return put(d, 'Fin Si');
        case 'for':
          put(d, 'Pour ' + algoName(x.v) + ' de ' + w(x.from) + ' à ' + w(x.to) + (x.step === 1 ? '' : ' (Pas = ' + x.step + ')') + ' Faire');
          body(x.b, d + 1); return put(d, 'Fin Pour');
        case 'while': put(d, 'Tant que ' + w(x.c) + ' Faire'); body(x.b, d + 1); return put(d, 'Fin Tant que');
        case 'repeat': put(d, 'Répéter'); body(x.b, d + 1); return put(d, 'Jusqu\'à ' + w(x.c));
        case 'case':
          put(d, 'Selon ' + w(x.e));
          x.cases.forEach(function (c) { put(d + 1, c.labels.map(function (l) { return l.v ? w(l.v) : w(l.a) + '..' + w(l.b); }).join(', ') + ' :'); body(c.b, d + 2); });
          if (x.other) { put(d + 1, 'Sinon'); body(x.other, d + 2); }
          return put(d, 'Fin Selon');
      }
    }
    function objects(s) {
      var groups = [];
      Object.keys(s.vars).forEach(function (n) {
        if (s.params.concat(s.consts).some(function (x) { return x.n === n; })) return;
        var text = typeText(s.vars[n]), g = groups.filter(function (x) { return x.text === text; })[0];
        if (g) g.names.push(algoName(n)); else groups.push({ text: text, names: [algoName(n)] });
      });
      if (!groups.length && !s.consts.length) return;
      out.push('TDO');
      s.consts.forEach(function (c) { put(1, 'Constante ' + algoName(c.n) + ' = ' + w(c.e)); });
      groups.forEach(function (g) { put(1, g.names.join(', ') + ' : ' + g.text); });
    }
    program.modules.forEach(function (m) {
      put(0, (m.isFn ? 'Fonction ' : 'Procédure ') + algoName(m.name) + '(' + m.params.map(function (x) {
        return (x.ref ? '@' : '') + algoName(x.n) + (x.type ? ' : ' + typeText(x.type) : '');
      }).join(', ') + ')' + (m.isFn && m.ret ? ' : ' + typeText(m.ret) : ''));
      out.push('Début'); body(m.body, 1); out.push('Fin'); objects(m); out.push('');
    });
    if (!main.body.length && program.modules.length) return out.join('\n').trimEnd();
    if (!main.body.length && !Object.keys(main.vars).length) return '';
    out.push('Algorithme Programme', 'Début'); body(main.body, 1); out.push('Fin');
    if (Object.keys(main.vars).length) { out.push(''); objects(main); }
    return out.join('\n');
  }

  function guarded(parse, write) {
    return function (text) {
      try { return { ok: true, code: write(parse(String(text).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' '))) }; }
      catch (error) {
        if (error instanceof Problem) return { ok: false, line: error.line, message: error.message };
        return { ok: false, line: 1, message: 'Je n’arrive pas à traduire ce programme.', cause: error };
      }
    };
  }
  root.SyntaAlgo = {
    toPython: guarded(parseAlgo, toPythonCode), toAlgo: guarded(parsePython, toAlgoCode),
    // Shared with algo-c.js (Algorithme ⇄ C, faculty students).
    core: { fail: fail, own: own, T: T, num: num, id: id, fn: fn, bin: bin, FN: FN, same: same, each: each, shift: shift, intValue: intValue, lookup: lookup, typeOf: typeOf,
      isText: isText, plain: plain, parseAlgo: parseAlgo, toAlgoCode: toAlgoCode, guarded: guarded },
  };
})(typeof window === 'undefined' ? globalThis : window);
