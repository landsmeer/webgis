/* What each processing tool asks for; kept apart so the geometry library loads only when needed */
export const TOOLS = [
  {id: 'buffer', name: 'Buffer', about: 'Draw a zone at a fixed distance around each feature.', params: [{k: 'dist', label: 'Distance in metres', type: 'number', value: 10}, {k: 'dissolve', label: 'Merge overlapping zones into one', type: 'check'}], geom: 'polygon'},
  {id: 'clip', name: 'Clip', about: 'Keep only the parts that fall inside another polygon layer.', overlay: 'Clip with'},
  {id: 'difference', name: 'Difference', about: 'Cut away the parts that overlap another polygon layer.', overlay: 'Cut away'},
  {id: 'intersection', name: 'Intersection', about: 'Overlay two layers and combine their attributes.', overlay: 'Overlay with'},
  {id: 'dissolve', name: 'Dissolve', about: 'Merge features, all together or per value of a field.', params: [{k: 'field', label: 'Keep separate per', type: 'field'}]},
  {id: 'join', name: 'Join by location', about: 'Copy attributes from the polygon that each feature lies in.', overlay: 'Take attributes from'},
  {id: 'count', name: 'Count points in polygons', about: 'Add a field with the number of points inside each polygon.', need: 'polygon', overlay: 'Points to count', overlayGeom: 'point'},
  {id: 'centroid', name: 'Centroids', about: 'Place a point in the middle of each feature.', params: [{k: 'inside', label: 'Always place the point inside the polygon', type: 'check'}], geom: 'point'},
  {id: 'hull', name: 'Convex hull', about: 'Draw the smallest outline without hollows around all features.', geom: 'polygon'},
  {id: 'simplify', name: 'Simplify', about: 'Remove vertices that hardly change the shape.', params: [{k: 'tol', label: 'Tolerance in metres', type: 'number', value: 1}]},
  {id: 'validate', name: 'Check geometry', about: 'List features with an invalid shape, such as crossing edges.'},
];
