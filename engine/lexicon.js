// Theme dictionary for short software product feedback.
// Each pattern is [regex, weight]. Weight 2 = specific evidence, 1 = weak hint.
// Order matters: it breaks ties, so more severe themes come first.
// Text is lowercased with apostrophes removed before matching ("can't" -> "cant").

export const THEMES = [
  { id: 'crashes', label: 'Crashes and bugs', patterns: [
    [/\bcrash(es|ed|ing)?\b/, 3], [/\b(freez(es|e|ing)|froze|frozen)\b/, 2],
    [/\b(force (close[sd]?|quit)s?|shuts? down|closes (itself|by itself|on its own|randomly|right after))\b/, 2],
    [/\b(wont|doesnt|will not|does not) (even )?(open|load|start|launch)\b/, 2],
    [/\b(bugs?|buggy|glitch(es|y)?)\b/, 2], [/\b(error (message|code)s?|errors?|broken|(stop(s|ped)?) working|reinstall(ed|ing)?)\b/, 1],
    [/\b(blank|white|black) screen\b/, 2], [/\b(does nothing|doesnt do anything|quits)\b/, 1],
  ] },
  { id: 'login', label: 'Login and account access', patterns: [
    [/\b(log ?in|logging in|logged (in|out)|log(s|ging)? (me )?out|sign ?in|signing (me )?(in|out)|signed (in|out)|signs? me out)\b/, 2],
    [/\b(password|passcode|2fa|two factor|verification (code|email)|locked out|sso|authentication|face id|touch id|fingerprint)\b/, 2],
    [/\b((new|old|second|empty|create|delete|my|an) (empty )?account|no user found|email address)\b/, 2],
    [/\b(sign ?up|register|registration|accounts?)\b/, 1],
  ] },
  { id: 'sync', label: 'Sync and data loss', patterns: [
    [/\b(sync(s|ed|ing)?|syncroni[sz]\w*|synchroni[sz]\w*)\b/, 2],
    [/\b(lost|deleted|erased|wiped|missing|disappear(s|ed|ing)?|vanish(es|ed)?) (all )?(of )?(my |the )?(data|notes?|files?|work|progress|history|entries|tasks?|stuff|everything)\b/, 3],
    [/\b(data|notes?|files?|progress|history|entries|tasks?|lists?) (is |are |was |were |got |just |keeps? )?(lost|gone|missing|deleted|erased|disappear(s|ed|ing)?|vanish(es|ed)?)\b/, 3],
    [/\b(backup|back up|across (my )?devices|(second|other) device|not saving|nothing \w+( \w+){0,3} saves|(doesnt|didnt|wont) save|overwr(ite|ites|ote|itten))\b/, 2],
    [/\b(duplicates?|duplicated|(shows?|showing) up twice|reappear\w*|keeps? coming back|come back|(dont|doesnt) show up (on|in))\b/, 2],
    [/\b(restore|refresh|was gone|vanished|disappear(s|ed)?)\b/, 1],
  ] },
  { id: 'performance', label: 'Speed and performance', patterns: [
    [/\b(slo+w+(ly|er|ness)?|sluggish|lag(s|gy|ging)?|laggy|stutter\w*|choppy)\b/, 2],
    [/\b(takes (forever|ages|too long|so long|a long time|\d+ seconds)|load(ing)? times?|long to (load|open|start))\b/, 2],
    [/\b(performance|speed|faster|loading|spinner|unresponsive|delay(s|ed)?)\b/, 1],
    [/\b(battery|drains?|memory|storage|overheats?|(runs|gets) hot|heats up|\d+ ?mb)\b/, 2],
  ] },
  { id: 'billing', label: 'Pricing and billing', patterns: [
    [/\b(price[sd]?|pricing|pricey|expensive|overpriced|cheaper|cost(s|ly)?|subscriptions?|subscribe|discount)\b/, 2],
    [/\b(bill(ed|ing)?|charged?|charges|refunds?|payments?|invoices?|paywall(ed)?|premium|free (tier|plan|version|trial)|paid (plan|version|for)|auto ?renew\w*|purchases?|checkout|card (was )?declined)\b/, 2],
    [/\b(pay(ing)?|money|upgrade|monthly|yearly|annual|a month|a year|cancel(led|ling|lation)?)\b/, 1],
  ] },
  { id: 'ads', label: 'Ads', patterns: [
    [/\b(ads?|adverts?|advertis(ing|ements?)|commercials)\b/, 3], [/\bpop ?ups?\b/, 1],
  ] },
  { id: 'notifications', label: 'Notifications and reminders', patterns: [
    [/\b(notifications?|notify|notified|reminders?|remind(s|ed)?|alerts?|snooze|quiet hours)\b/, 2],
    [/\b(push messages?|too many emails|spam(my|ming)?|ping(s|ed|ing)( me)?|buzz(es|ed|ing)?)\b/, 2],
  ] },
  { id: 'sharing', label: 'Sharing and collaboration', patterns: [
    [/\b(shar(e|es|ed|ing)|collaborat\w*|invit(e|es|ed|ation))\b/, 2],
    [/\b(assign (tasks? )?to|teammates?|group (project|feature|member)s?|(join|leave) (a |the )?(group|team)|remove someone|view only|permissions?)\b/, 2],
    [/\b(groups?|team|members?|roommates?|owner|comments? on)\b/, 1],
  ] },
  { id: 'search', label: 'Search and organization', patterns: [
    [/\b(search(es|ed|ing)?|filters?|filtering)\b/, 2],
    [/\b(sort(ing)?( by)?|tags?|folders?|archived?|organi[sz](e|ing|ation))\b/, 2],
    [/\bfind (old |my |a |the )?\w+\b/, 1],
  ] },
  { id: 'integrations', label: 'Integrations and export', patterns: [
    [/\b(integrat(e|es|ed|ion|ions)|api|webhooks?|zapier|slack|google (cal|calendar|drive|docs)|outlook|apple health|canvas|ical|ics)\b/, 2],
    [/\b(export(s|ed|ing)?|import(s|ed|ing)?|csv|pdf|print(s|ing)?|connect (it )?(to|with)|download (all )?(of )?my (data|information))\b/, 2],
    [/\b(connection|disconnects?)\b/, 1],
  ] },
  { id: 'offline', label: 'Offline use', patterns: [
    [/\b(offline|without (internet|wifi|wi fi|data|a connection|signal)|no (internet|wifi|signal|connection)|airplane mode|on a (flight|plane))\b/, 3],
  ] },
  { id: 'calendar', label: 'Calendar and scheduling', patterns: [
    [/\b((day|week|month) view|recurring|repeating|repeat every|reschedul\w*|week starts)\b/, 2],
    [/\b(calendar|schedul(e|es|ing)|due dates?|time ?zones?|holidays?)\b/, 1],
  ] },
  { id: 'dark-mode', label: 'Appearance and accessibility', patterns: [
    [/\b(dark (mode|theme)|night mode|light mode)\b/, 3],
    [/\b(hard to read|high contrast|screen reader|voice ?over|accessibility|font( size)?|text size|(white|bright) (background|screen)|blinding)\b/, 2],
    [/\b(themes?|colou?rs?|contrast|too bright|tiny|icons? (look|are)|ugly)\b/, 1],
  ] },
  { id: 'widgets', label: 'Widgets and wearables', patterns: [
    [/\b(widgets?|(apple |smart )?watch app|apple watch|wear ?os)\b/, 2],
  ] },
  { id: 'usability', label: 'Ease of use and navigation', patterns: [
    [/\b(confusing|confused|unintuitive|intuitive|hard to (use|find|navigate|figure out|understand|tell)|difficult to (use|find|navigate))\b/, 2],
    [/\b(navigat(e|ion|ing)|interface|ui|ux|layout|redesign|new design|cluttered?|clunky|easy to use|user friendly|unlabell?ed|compact view|empty space|\d+ taps)\b/, 2],
    [/\b(menus?|buttons?|too many (taps|clicks|steps)|onboarding|tutorial|swipe|checkbox|simpler|cant tell|where (is|did))\b/, 1],
  ] },
  { id: 'support', label: 'Customer support', patterns: [
    [/\b(customer (support|service)|support (team|ticket|staff|agent)|help ?(desk|center|centre)|(ur|your) support)\b/, 3],
    [/\b(no (reply|response)|never (replied|responded|answers?|answered)|contacted (you|them))\b/, 2],
    [/\bsupport\b/, 1],
  ] },
];

export const PRAISE = { id: 'praise', label: 'General praise' };
