/**
 * Room category → color palette (IndoorNav Wayfinding System)
 * Used by both the admin floor CAD editor and the visitor map.
 */

export const CATEGORY_COLORS = {
  room: '#F9F9F6',
  hall: '#EEEEEB',
  classroom: '#F4F4F1',
  auditorium: '#E8E8E5',
  shop: '#F4EFE8',
  gym: '#E2E4D4',
  cafeteria: '#F6EAE2',
  library: '#EDEFE8',
  reception: '#E2FAAF',
  clinic: '#E6EFE6',
  storage: '#E8E8E5',
  corridor: '#F4F4F1',
  ramp: '#E2E4D4',
  exit: '#FFDBD1',
  meeting: '#EFECE6',
  lab: '#EFECE4',
  office: '#F4F4F1',
  washroom: '#E5ECEB',
  department: '#E8EAE0',
  stairs: '#F4F4F1',
  lift: '#E2FAAF',
  entrance: '#FFDBD1',
  other: '#F9F9F6',
};

/**
 * Get the display color for a room.
 * If the room has a custom color override, use that.
 * Otherwise, fall back to the category default.
 */
export function getRoomColor(room) {
  if (room.color) return room.color;
  return CATEGORY_COLORS[room.category] || CATEGORY_COLORS.other;
}

/**
 * Category display labels for the map legend.
 */
export const CATEGORY_LABELS = {
  room: 'Room',
  hall: 'Hall',
  classroom: 'Classroom',
  auditorium: 'Auditorium',
  shop: 'Shop',
  gym: 'Gym',
  cafeteria: 'Cafeteria',
  library: 'Library',
  reception: 'Reception',
  clinic: 'Clinic',
  storage: 'Storage',
  corridor: 'Corridor',
  ramp: 'Ramp',
  exit: 'Exit',
  meeting: 'Meeting room',
  lab: 'Lab',
  office: 'Office',
  washroom: 'Washroom',
  department: 'Department',
  stairs: 'Stairs',
  lift: 'Lift / Elevator',
  entrance: 'Entrance',
  other: 'Other',
};
