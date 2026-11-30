// Which side the office is on — plaintiff or defendant — and the rule every
// prompt follows so the two sides are never swapped.
//
// The party in whose name the statement of claim was filed is the plaintiff;
// the party that filed the defence is the defendant. When the office filed the
// claim for its client, the client is the plaintiff and the other side the
// defendant — and the reverse. A reply draft and the daily briefing both got
// this wrong at times, calling the other side by our client's role.

import type { Ctx } from './tenant';

/** role -> [the other side's role, Arabic for the role, Arabic for the other side's] */
const ROLES: Record<string, [string, string, string]> = {
  תובע: ['נתבע', 'المدّعي/المدّعية', 'المدّعى عليه/المدّعى عليها'],
  נתבע: ['תובע', 'المدّعى عليه/المدّعى عليها', 'المدّعي/المدّعية'],
  מבקש: ['משיב', 'الطالب/الطالبة', 'المطلوب ضدّه/ضدّها'],
  משיב: ['מבקש', 'المطلوب ضدّه/ضدّها', 'الطالب/الطالبة'],
  עותר: ['משיב', 'الملتمس/الملتمسة', 'الملتمس ضدّه/ضدّها'],
};

/** The side recorded for the case: what the lawyer chose on the case screen,
 *  or what the last "suggested action" analysis found. '' when none. */
export async function knownRepresentedParty(ctx: Ctx, caseId: string): Promise<string> {
  if (!caseId) return '';
  try {
    const r = await ctx.db
      .prepare(
        "SELECT represented_party AS p FROM case_suggested_actions WHERE upper(case_id) = upper(?1) AND represented_party IS NOT NULL AND represented_party != '' ORDER BY rowid DESC LIMIT 1",
      )
      .bind(caseId)
      .first<{ p: string | null }>();
    const p = String(r?.p || '').trim();
    return Object.keys(ROLES).find((k) => p.includes(k)) || '';
  } catch {
    return '';
  }
}

/** The rule, in the language of the prompt it joins. */
export function partyRoleRule(lang: 'ar' | 'en', clientName: string, known: string): string {
  const other = known ? ROLES[known] : undefined;
  if (lang === 'ar') {
    return (
      '\n\nقاعدة تحديد صفة الأطراف (إلزامية، طبّقها قبل أي صياغة): حدِّد أولاً صفة موكّلنا' +
      (clientName ? ' (' + clientName + ')' : '') +
      ' في الدعوى، ولا تخلط بين الطرفين أبداً. مَن قُدِّمت لائحة الدعوى (כתב תביעה) أو الطلب الفاتح للإجراء باسمه هو المدّعي/المدّعية (أو الطالب/الطالبة)، ومَن قدّم لائحة الجواب/الدفاع (כתב הגנה) هو المدّعى عليه/المدّعى عليها (أو المطلوب ضدّه/ضدّها). فإذا كان مكتبنا قد قدّم لائحة الدعوى باسم موكّلنا فموكّلنا هو المدّعي والطرف الآخر هو المدّعى عليه؛ وإذا كانت الدعوى مقدَّمة ضد موكّلنا وقدّم مكتبنا لائحة الجواب فموكّلنا هو المدّعى عليه والطرف الآخر هو المدّعي. الطرف الآخر يحمل دائماً الصفة المعاكسة لصفة موكّلنا. تقديم مستند لاحق (رد، طلب مرحلي) لا يغيّر الصفة في الدعوى الأصلية؛ في طلب مرحلي يجوز استعمال «الطالب/المطلوب ضدّه» لذلك الطلب وحده. استعمل الصفة الصحيحة، بالتذكير أو التأنيث الصحيح، بثبات في كل النص: لا تسمِّ موكّلنا بصفة الطرف الآخر ولا العكس، ولا تنسب ادعاءات طرف إلى الطرف الآخر.' +
      (other
        ? ' الصفة المسجَّلة في الملف: موكّلنا هو ' +
          other[1] +
          ' («' +
          known +
          '») والطرف الآخر هو ' +
          other[2] +
          ' («' +
          other[0] +
          '»). اعتمدها، إلا إذا أظهرت المستندات نفسها بوضوح (مَن قدّم لائحة الدعوى) خلاف ذلك.'
        : '')
    );
  }
  return (
    '\n\nParty roles (binding — settle this before writing anything): first decide the role of OUR CLIENT' +
    (clientName ? ' (' + clientName + ')' : '') +
    ' in the case, and never swap the two sides. The party in whose name the statement of claim (כתב תביעה / لائحة دعوى) or the opening application was filed is the PLAINTIFF (תובע/תובעת, المدّعي/المدّعية — or applicant, מבקש/ת); the party that filed the statement of defence (כתב הגנה / لائحة جواب) is the DEFENDANT (נתבע/נתבעת, المدّعى عليه/عليها — or respondent, משיב/ה). If our office filed the claim for our client, our client is the plaintiff and the other side is the defendant; if the claim was filed against our client and our office filed the defence, our client is the defendant and the other side is the plaintiff. The other side always carries the role opposite to our client\'s. A later filing (a reply, an interim application) does not change the roles in the main claim. Use the right role, in the right grammatical gender, consistently: never call our client by the other side\'s role or the reverse, and never attribute one side\'s claims to the other.' +
    (other
      ? ' Recorded for this case: our client is the ' +
        known +
        ' and the other side is the ' +
        other[0] +
        '. Follow it unless the documents themselves clearly show otherwise (who filed the statement of claim).'
      : '')
  );
}
