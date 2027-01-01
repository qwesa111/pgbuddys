import { seedDemo } from './data/seed';
import type { DemoRole, DemoState } from './demoTypes';
import { validateState } from './services/demoService';
export const storageKey = (role: DemoRole) => `pgbuddy.demo.v1.${role}`;
export function readDemo(role: DemoRole): DemoState {
  try {
    const raw = localStorage.getItem(storageKey(role));
    if (raw) {
      const value = JSON.parse(raw) as DemoState;
      if (value.version === 1 && value.role === role && value.records && value.preferences) {
        if (!Array.isArray(value.floors) || !Array.isArray(value.beds)) {
          value.floors = [];
          value.beds = [];
          for (const room of value.rooms) {
            let floor = value.floors.find(item => item.propertyId === room.propertyId && item.name === room.floor);
            if (!floor) {
              floor = {id: `demo-floor-${room.propertyId}-${value.floors.filter(item => item.propertyId === room.propertyId).length}`, propertyId: room.propertyId, name: room.floor};
              value.floors.push(floor);
            }
            for (let number = 1; number <= room.beds; number++) value.beds.push({
              id: `demo-bed-${room.id}-${number}`, propertyId: room.propertyId, floorId: floor.id, roomId: room.id,
              number, status: value.tenants.some(tenant => tenant.status === 'Active' && tenant.roomId === room.id && tenant.bed === number) ? 'Occupied' : 'Available',
            });
          }
        }
        value.selectedPropertyId = value.selectedPropertyId || '';
        value.rentRequests = Array.isArray(value.rentRequests) ? value.rentRequests : [];
        value.transferRequests = Array.isArray(value.transferRequests) ? value.transferRequests : [];
        value.conversionRequests = Array.isArray(value.conversionRequests) ? value.conversionRequests : [];
        const propertyDefaults = seedDemo(role).properties[0];
        value.properties = value.properties.map(property => ({
          ...propertyDefaults,
          ...property,
          images: Array.isArray(property.images) ? property.images : propertyDefaults.images,
          amenities: Array.isArray(property.amenities) ? property.amenities : propertyDefaults.amenities,
          sharingTypes: Array.isArray(property.sharingTypes) ? property.sharingTypes : ['Single','Double','Triple','Four'],
          sharingRent: property.sharingRent || {},
          location: property.location || {},
          photoCategories: property.photoCategories || {},
          safety: Array.isArray(property.safety) ? property.safety : [],
          roomFacilities: Array.isArray(property.roomFacilities) ? property.roomFacilities : [],
          facilityTimings: property.facilityTimings || {},
          foodOptions: property.foodOptions || {available:Boolean(property.food),type:'Vegetarian',breakfast:false,breakfastTime:'',lunch:false,lunchTime:'',dinner:false,dinnerTime:'',carriage:false,items:[],weeklyMenu:{}},
          policies: property.policies || {quietHours:'',gateRestrictions:'',smoking:'',alcohol:'',visitors:'',checkoutNotice:'',refundPeriod:'',customRules:''},
        }));
        const occupiedBedKeys = new Set(value.tenants
          .filter(tenant => tenant.status === 'Active')
          .map(tenant => `${tenant.roomId}:${tenant.bed}`));
        value.beds = value.beds.map(bed => {
          const occupied = occupiedBedKeys.has(`${bed.roomId}:${bed.number}`);
          if (occupied) return bed.status === 'Occupied' ? bed : {...bed, status: 'Occupied'};
          if (bed.status === 'Occupied') return {...bed, status: 'Available'};
          return bed;
        });
        if (validateState(value).length !== 0) return seedDemo(role);
        const defaults = seedDemo(role);
        for (const key of Object.keys(defaults.records)) {
          if (!Array.isArray(value.records[key])) value.records[key]=defaults.records[key];
          if (value.records[key].some(record=>!record||typeof record.title!=='string'||typeof record.description!=='string'||!Array.isArray(record.history))) return defaults;
        }
        return value;
      }
    }
  } catch { /* Corrupt or unavailable storage falls back to an in-memory seed. */ }
  return seedDemo(role);
}
export function saveDemo(s: DemoState) {
  try { localStorage.setItem(storageKey(s.role), JSON.stringify(s)); return true; } catch { return false; }
}
