// PROTOTYPE: accounts and credits, simulated in sessionStorage. No passwords are stored and no
// payment is taken. Every number below is a PLACEHOLDER: set real prices and costs before launch.
window.VM = (() => {
  const UNIT = 'credits'; // rename the currency here (e.g. 'tokens')
  const PRICING = {
    placeholder: true,
    welcomeCredits: 50, // granted once the email is verified
    perExploreAction: 1, // one AI request per browser action
    perRender: 10, // filming + rendering one ad
    packs: [
      {id: 'starter', name: 'Starter', credits: 100, price: 10},
      {id: 'growth', name: 'Growth', credits: 500, price: 40, note: 'Best value'},
      {id: 'studio', name: 'Studio', credits: 2000, price: 140},
    ],
  };
  const KEY = 'vm-account';
  const read = () => JSON.parse(sessionStorage.getItem(KEY) || 'null');
  const write = (account) => { sessionStorage.setItem(KEY, JSON.stringify(account)); return account; };

  return {
    UNIT,
    PRICING,
    account: read,
    /** Created unverified; credits arrive with verification. Only the email is kept. */
    signUp(email) { return write({email, verified: false, credits: 0, history: []}); },
    signIn(email) { return write(read()?.email === email ? read() : {email, verified: true, credits: PRICING.welcomeCredits, history: []}); },
    verify() {
      const account = read();
      if (!account || account.verified) return account;
      return write({...account, verified: true, credits: PRICING.welcomeCredits,
        history: [{label: 'Welcome credits', amount: PRICING.welcomeCredits}]});
    },
    signOut() { sessionStorage.removeItem(KEY); },
    /** Add or charge credits. Consecutive changes with the same label merge into one history line. */
    change(amount, label) {
      const account = read();
      if (!account) return null;
      const [last, ...rest] = account.history;
      const history = last?.label === label ? [{label, amount: last.amount + amount}, ...rest] : [{label, amount}, ...account.history];
      return write({...account, credits: account.credits + amount, history: history.slice(0, 20)});
    },
    estimate(actions) { return actions * PRICING.perExploreAction + PRICING.perRender; },
    format: (n) => `${n.toLocaleString()} ${UNIT}`,
  };
})();
