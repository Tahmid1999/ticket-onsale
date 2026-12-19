import { effectiveRole, ROLE_RANK } from './roles.decorator';

describe('effectiveRole', () => {
  it('takes the lower of the actual role and the view-as role', () => {
    expect(effectiveRole('owner', 'box_office')).toBe('box_office');
    expect(effectiveRole('door', 'owner')).toBe('door');
    expect(effectiveRole('manager', 'manager')).toBe('manager');
  });

  it('uses the actual role when there is no view-as', () => {
    expect(effectiveRole('owner')).toBe('owner');
    expect(effectiveRole('box_office', null)).toBe('box_office');
  });

  it('ranks owner > manager > box_office > door', () => {
    expect(ROLE_RANK.owner).toBeGreaterThan(ROLE_RANK.manager);
    expect(ROLE_RANK.manager).toBeGreaterThan(ROLE_RANK.box_office);
    expect(ROLE_RANK.box_office).toBeGreaterThan(ROLE_RANK.door);
  });
});
