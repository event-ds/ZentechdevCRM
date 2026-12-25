import { describe, expect, it } from 'vitest';
import { safeDecodeToken, toQuotationView } from './public';
describe('plan3 public', () => {
  it('label items and city render', () => {
    const v = toQuotationView({ id:'1', title:'Wedding', city:'Jabalpur', total:100, items:[{label:'Decor',qty:1,unitPrice:100}] }, [{name:'Decor',detail:null,qty:1,unitPrice:100,amount:100}]);
    expect(v.eventLocation).toBe('Jabalpur'); expect(v.items[0].name).toBe('Decor');
  });
  it('safe decode malformed', () => { expect(safeDecodeToken('%E0%A4%A')).toBe('%E0%A4%A'); });
});
