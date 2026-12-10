// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { QTI_ASSESSMENT_FILE, generate, qtiManifest, toQti, toQtiPackage } from '../src/core/quiz';
import { readZip } from './zip-reader';

describe('QTI package', () => {
  it('packages the QTI as the .zip Canvas imports, with a manifest pointing at the assessment', () => {
    const six = generate(11, 6);
    const files = readZip(toQtiPackage(six, 'Cache Miss Theater questions', new Date(Date.UTC(2026, 11, 10))));
    expect(files.map((f) => f.name)).toEqual(['imsmanifest.xml', QTI_ASSESSMENT_FILE]);
    const parse = (xml: string) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
      return doc;
    };
    const manifest = parse(files[0]?.text ?? '');
    expect(manifest.documentElement.localName).toBe('manifest');
    expect(manifest.documentElement.namespaceURI).toBe('http://www.imsglobal.org/xsd/imscp_v1p1');
    const resources = [...manifest.getElementsByTagName('resource')];
    expect(resources).toHaveLength(1);
    expect(resources[0]?.getAttribute('type')).toBe('imsqti_xmlv1p2');
    const hrefs = [...manifest.getElementsByTagName('file')].map((f) => f.getAttribute('href'));
    expect(hrefs).toEqual([QTI_ASSESSMENT_FILE]);
    // The file the manifest names is in the package, and it is the assessment.
    const assessment = files.find((f) => f.name === hrefs[0]);
    expect(assessment?.text).toBe(toQti(six));
    const qti = parse(assessment?.text ?? '');
    expect(qti.documentElement.localName).toBe('questestinterop');
    expect(qti.getElementsByTagName('item')).toHaveLength(6);
  });

  it('escapes the title in the manifest', () => {
    expect(qtiManifest('A & <B>')).toContain('A &amp; &lt;B&gt;');
  });
});
