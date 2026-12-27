export interface ChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface ChatPantryItem {
  name: string;
  quantity: number;
  unit: string;
  daysLeft: number;
}

export interface ChatErrandItem {
  title: string;
  place: string;
  timing: string;
}

export interface ChatContextPayload {
  pantry?: ChatPantryItem[];
  errands?: ChatErrandItem[];
}

function evaluateSimpleMath(expr: string): number | null {
  const cleaned = expr.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(cleaned) || cleaned.length > 64) {
    return null;
  }

  let pos = 0;

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/')) {
      const op = cleaned[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseFactor(): number | null {
    if (pos >= cleaned.length) return null;
    if (cleaned[pos] === '+' || cleaned[pos] === '-') {
      const sign = cleaned[pos++] === '-' ? -1 : 1;
      const val = parseFactor();
      return val === null ? null : sign * val;
    }
    if (cleaned[pos] === '(') {
      pos++;
      const inner = parseExpression();
      if (inner === null || cleaned[pos] !== ')') return null;
      pos++;
      return inner;
    }
    const start = pos;
    let dots = 0;
    while (pos < cleaned.length && ((cleaned[pos] >= '0' && cleaned[pos] <= '9') || cleaned[pos] === '.')) {
      if (cleaned[pos] === '.') dots++;
      pos++;
    }
    if (pos === start || dots > 1) return null;
    const num = Number(cleaned.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  }

  const result = parseExpression();
  if (result === null || pos !== cleaned.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

function formatPantryList(items: ChatPantryItem[]): string {
  return items
    .map((item) => {
      const expiry =
        item.daysLeft <= 0
          ? 'expires today'
          : item.daysLeft === 1
            ? '1 day left'
            : `${item.daysLeft} days left`;
      return `- ${item.name} (${item.quantity} ${item.unit}, ${expiry})`;
    })
    .join('\n');
}

function buildCookingReply(pantry: ChatPantryItem[]): string {
  if (pantry.length === 0) {
    return [
      'Your pantry list is currently empty, so here are three quick no-fuss dinner ideas using common staples:',
      '- Garlic olive-oil pasta (spaghetti, olive oil, garlic, chili flakes, parmesan)',
      '- Crispy vegetable fried rice or omelette with whatever fresh veg you have on hand',
      '- Warm toasted cheese & tomato soup or flatbread',
      'Tip: Add a few items to your Pantry tab (or snap a receipt) and ask me again for tailored recipes.',
    ].join('\n\n');
  }

  const sorted = [...pantry].sort((a, b) => a.daysLeft - b.daysLeft);
  const urgent = sorted.filter((i) => i.daysLeft <= 3);
  const useFirst = (urgent.length > 0 ? urgent : sorted).slice(0, 5);
  const namesLower = sorted.map((i) => i.name.toLowerCase()).join(' ');

  const ideas: string[] = [];
  if (namesLower.includes('egg') || namesLower.includes('cheese') || namesLower.includes('spinach') || namesLower.includes('mushroom')) {
    ideas.push('- **15-minute skillet frittata or omelette**: Toss in your soonest-expiring veggies and cheese for a fast, zero-waste dinner.');
  }
  if (namesLower.includes('pasta') || namesLower.includes('tomato') || namesLower.includes('cream') || namesLower.includes('garlic')) {
    ideas.push('- **One-pan pantry pasta**: Sauté aromatics, fold in your fresh produce or dairy, and toss with pasta and a splash of cooking water.');
  }
  if (namesLower.includes('rice') || namesLower.includes('chicken') || namesLower.includes('tofu') || namesLower.includes('carrot') || namesLower.includes('pepper')) {
    ideas.push('- **Quick stir-fry bowl**: Sear your protein or veggies over high heat with soy/garlic and serve over rice.');
  }
  if (ideas.length === 0) {
    const topNames = useFirst.map((i) => i.name).join(', ');
    ideas.push(
      `- **Use-it-up skillet or grain bowl**: Combine ${topNames} with olive oil, salt, pepper, and any herbs or spices you have.`,
      '- **Warm soup or toast**: Roast or simmer the items expiring soonest and serve with crusty bread or grains.'
    );
  }

  return [
    urgent.length > 0
      ? `Here are the items in your pantry to use first:\n${formatPantryList(useFirst)}`
      : `Here is what you currently have in your pantry:\n${formatPantryList(useFirst)}`,
    `Quick dinner ideas for tonight:\n${ideas.join('\n')}`,
  ].join('\n\n');
}

function buildErrandsReply(errands: ChatErrandItem[]): string {
  if (errands.length === 0) {
    return 'You have no open errands right now. Everything on your list is checked off!';
  }
  const byTiming = [...errands].sort((a, b) => {
    const order: Record<string, number> = { today: 0, this_week: 1, anytime: 2 };
    return (order[a.timing] ?? 3) - (order[b.timing] ?? 3);
  });
  const lines = byTiming.slice(0, 12).map((e) => {
    const timingLabel = e.timing === 'today' ? 'Today' : e.timing === 'this_week' ? 'This week' : 'Anytime';
    return `- ${e.title} (${e.place} · ${timingLabel})`;
  });
  return `You have ${errands.length} open errand${errands.length === 1 ? '' : 's'}:\n\n${lines.join('\n')}`;
}

/**
 * Generates a deterministic, helpful response when Gemini is not configured or temporarily unavailable.
 */
export function buildFallbackChatReply(
  messages: ChatHistoryItem[],
  context?: ChatContextPayload | null
): string {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const query = (lastUser?.text ?? '').trim();
  const q = query.toLowerCase();
  const pantry = context?.pantry ?? [];
  const errands = context?.errands ?? [];

  if (!query) {
    return 'Ask me anything — from science and Swiss everyday life to what to cook with your pantry tonight!';
  }

  // Preset 1: Hawking radiation / black holes
  if (q.includes('hawking') || (q.includes('black hole') && q.includes('evaporat'))) {
    return [
      'Black holes slowly lose mass and evaporate through **Hawking radiation**, a quantum effect predicted by Stephen Hawking in 1974:',
      '- **Quantum vacuum near the horizon**: Even empty space constantly fluctuates with pairs of virtual particles and antiparticles.',
      '- **Splitting at the event horizon**: Right at a black hole’s boundary, one particle can fall inward (carrying negative energy relative to the outside) while its partner escapes as real radiation.',
      '- **Gradual mass loss**: Because energy is conserved, the escaping radiation reduces the black hole’s total mass-energy.',
      '- **Smaller = faster**: A stellar-mass black hole takes far longer than the current age of the universe to evaporate, whereas tiny hypothetical micro black holes would radiate intensely and vanish rapidly.',
    ].join('\n\n');
  }

  // Preset 2 & general pantry/cooking queries
  if (
    q.includes('cook') ||
    q.includes('recipe') ||
    q.includes('dinner') ||
    q.includes('tonight') ||
    q.includes('expir') ||
    q.includes('fridge') ||
    q.includes('pantry')
  ) {
    if (q.includes('expir') && !q.includes('cook') && !q.includes('recipe') && !q.includes('tonight')) {
      if (pantry.length === 0) {
        return 'Your pantry is currently empty, so nothing is expiring right now.';
      }
      const urgent = [...pantry].sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 8);
      return `Here are your pantry items ordered by soonest expiry:\n\n${formatPantryList(urgent)}`;
    }
    return buildCookingReply(pantry);
  }

  // Preset 3: Swiss Half-Fare vs GA travelcard
  if (q.includes('half-fare') || q.includes('halbtax') || (q.includes('swiss') && q.includes('ga'))) {
    return [
      'Here is the simple difference between the Swiss **Half-Fare (Halbtax)** and the **GA Travelcard (Generalabonnement)**:',
      '- **Half-Fare (Halbtax)**: You pay a modest annual fee (~CHF 190/year for adults, ~CHF 170 on renewal) and get **50% off** almost all trains, buses, trams, and many boats/mountain railways in Switzerland. Best if you travel occasionally or mostly take short/medium trips.',
      '- **GA Travelcard**: You pay a flat monthly or annual fee (~CHF 3,995/year for 2nd class adults) for **unlimited travel** across nearly the entire Swiss public transport network without buying individual tickets. Best if you commute daily or take frequent long-distance trips.',
      '- **Rule of thumb**: If you spend more than ~CHF 320/month on Half-Fare tickets, a GA usually pays for itself. Otherwise, Half-Fare + SBB Saver Day Passes / EasyRide is almost always cheaper.',
    ].join('\n\n');
  }

  // Preset 4: 5-minute mental clarity routine
  if (q.includes('mental clarity') || (q.includes('5-minute') && q.includes('routine'))) {
    return [
      'Here is a crisp **5-minute mental clarity routine** before starting work:',
      '- **Minute 1 — Reset your breathing**: Sit upright, drop your shoulders, and take 5 slow breaths (4 seconds in, 6 seconds out).',
      '- **Minute 2 — Clear visual noise**: Close extra tabs, silence non-urgent notifications, and put a glass of water next to you.',
      '- **Minutes 3–4 — Pick your Top 3**: Write down the 3 things that would make today a win, and circle the single most important one.',
      '- **Minute 5 — Launch small**: Open only the file or tool needed for that #1 task and commit to 10 uninterrupted minutes.',
    ].join('\n\n');
  }

  // Errands / shopping list queries
  if (q.includes('errand') || q.includes('shopping') || q.includes('grocer') || q.includes('buy') || q.includes('to-do') || q.includes('todo')) {
    return buildErrandsReply(errands);
  }

  // Basic arithmetic
  const mathMatch = q.match(/(?:what is|calculate|compute|solve)?\s*([0-9+\-*/().\s]{3,64})\??$/i);
  if (mathMatch && /[+\-*/]/.test(mathMatch[1])) {
    const val = evaluateSimpleMath(mathMatch[1]);
    if (val !== null) {
      const formatted = Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
      return `${mathMatch[1].trim()} = **${formatted}**`;
    }
  }

  // Greetings & identity
  if (/^(hi|hello|hey|hoi|salut|bonjour|ciao|good morning|good evening)\b/.test(q)) {
    return 'Hi! I’m Bob. You can ask me about your pantry, what to cook tonight, your open errands, quick calculations, or general questions.';
  }

  if (q.includes('who are you') || q.includes('what can you do') || q === 'help') {
    return [
      'I’m **Bob**, your household and everyday assistant.',
      '- **Kitchen & Pantry**: Ask what’s expiring soon or what to cook tonight from your pantry.',
      '- **Errands**: Ask what’s on your shopping or errand list.',
      '- **General Q&A**: Add a `GEMINI_API_KEY` in `.env` (or Settings > Secrets) to unlock full live Gemini AI answers for every topic in the universe.',
    ].join('\n\n');
  }

  // General fallback for arbitrary questions when GEMINI_API_KEY is not configured
  const pantryHint =
    pantry.length > 0
      ? `Right now I can see **${pantry.length} pantry item${pantry.length === 1 ? '' : 's'}** and **${errands.length} open errand${errands.length === 1 ? '' : 's'}** in your household.`
      : `Right now I can also help with your household pantry, cooking ideas, errands, and quick calculations.`;

  return [
    `I’m currently running in **offline mode** because \`GEMINI_API_KEY\` is not configured on the server, so I don’t have live AI access to answer "${query}" in full detail.`,
    pantryHint,
    'To enable full AI answers for any question, set `GEMINI_API_KEY` in your `.env` file (or Settings > Secrets) and restart the server.',
  ].join('\n\n');
}
