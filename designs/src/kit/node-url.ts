import punycode from 'punycode/';

export const domainToUnicode = (domain: string) => punycode.toUnicode(domain);
