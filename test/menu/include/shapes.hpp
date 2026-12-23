#pragma once

/// @file
/// Many small classes, for a sidebar that is too long to be in every page. `test/menu` is a site of them.

/// @defgroup shapes Shapes
/// @brief What can be drawn.

/// @defgroup solids Solids
/// @ingroup shapes
/// @brief Shapes with a volume.

/// @defgroup units Units
/// @brief What lengths are measured in.

/// Plane and solid shapes.
namespace shapes {

/// A polygon with 3 corners.
/// @ingroup shapes
struct Polygon1 {};

/// A polygon with 4 corners.
/// @ingroup shapes
struct Polygon2 {};

/// A polygon with 5 corners.
/// @ingroup shapes
struct Polygon3 {};

/// A polygon with 6 corners.
/// @ingroup shapes
struct Polygon4 {};

/// A polygon with 7 corners.
/// @ingroup shapes
struct Polygon5 {};

/// A polygon with 8 corners.
/// @ingroup shapes
struct Polygon6 {};

/// A polygon with 9 corners.
/// @ingroup shapes
struct Polygon7 {};

/// A polygon with 10 corners.
/// @ingroup shapes
struct Polygon8 {};

/// A polygon with 11 corners.
/// @ingroup shapes
struct Polygon9 {};

/// A polygon with 12 corners.
/// @ingroup shapes
struct Polygon10 {};

/// A polygon with 13 corners.
/// @ingroup shapes
struct Polygon11 {};

/// A polygon with 14 corners.
/// @ingroup shapes
struct Polygon12 {};

/// A polygon with 15 corners.
/// @ingroup shapes
struct Polygon13 {};

/// A polygon with 16 corners.
/// @ingroup shapes
struct Polygon14 {};

/// A polygon with 17 corners.
/// @ingroup shapes
struct Polygon15 {};

/// A polygon with 18 corners.
/// @ingroup shapes
struct Polygon16 {};

/// A polygon with 19 corners.
/// @ingroup shapes
struct Polygon17 {};

/// A polygon with 20 corners.
/// @ingroup shapes
struct Polygon18 {};

/// A polygon with 21 corners.
/// @ingroup shapes
struct Polygon19 {};

/// A polygon with 22 corners.
/// @ingroup shapes
struct Polygon20 {};

/// A polygon with 23 corners.
/// @ingroup shapes
struct Polygon21 {};

/// A polygon with 24 corners.
/// @ingroup shapes
struct Polygon22 {};

/// A polygon with 25 corners.
/// @ingroup shapes
struct Polygon23 {};

/// A polygon with 26 corners.
/// @ingroup shapes
struct Polygon24 {};

/// A polygon with 27 corners.
/// @ingroup shapes
struct Polygon25 {};

/// A polygon with 28 corners.
/// @ingroup shapes
struct Polygon26 {};

/// A polygon with 29 corners.
/// @ingroup shapes
struct Polygon27 {};

/// A polygon with 30 corners.
/// @ingroup shapes
struct Polygon28 {};

/// A polygon with 31 corners.
/// @ingroup shapes
struct Polygon29 {};

/// A polygon with 32 corners.
/// @ingroup shapes
struct Polygon30 {};

/// A polygon with 33 corners.
/// @ingroup shapes
struct Polygon31 {};

/// A polygon with 34 corners.
/// @ingroup shapes
struct Polygon32 {};

/// A polygon with 35 corners.
/// @ingroup shapes
struct Polygon33 {};

/// A polygon with 36 corners.
/// @ingroup shapes
struct Polygon34 {};

/// A polygon with 37 corners.
/// @ingroup shapes
struct Polygon35 {};

/// A polygon with 38 corners.
/// @ingroup shapes
struct Polygon36 {};

/// A polygon with 39 corners.
/// @ingroup shapes
struct Polygon37 {};

/// A polygon with 40 corners.
/// @ingroup shapes
struct Polygon38 {};

/// A polygon with 41 corners.
/// @ingroup shapes
struct Polygon39 {};

/// A polygon with 42 corners.
/// @ingroup shapes
struct Polygon40 {};

/// A polygon with 43 corners.
/// @ingroup shapes
struct Polygon41 {};

/// A polygon with 44 corners.
/// @ingroup shapes
struct Polygon42 {};

/// A polygon with 45 corners.
/// @ingroup shapes
struct Polygon43 {};

/// A polygon with 46 corners.
/// @ingroup shapes
struct Polygon44 {};

/// A polygon with 47 corners.
/// @ingroup shapes
struct Polygon45 {};

/// A prism over a polygon with 3 corners.
/// @ingroup solids
struct Prism1 {};

/// A prism over a polygon with 4 corners.
/// @ingroup solids
struct Prism2 {};

/// A prism over a polygon with 5 corners.
/// @ingroup solids
struct Prism3 {};

/// A prism over a polygon with 6 corners.
/// @ingroup solids
struct Prism4 {};

/// A prism over a polygon with 7 corners.
/// @ingroup solids
struct Prism5 {};

/// A prism over a polygon with 8 corners.
/// @ingroup solids
struct Prism6 {};

/// A prism over a polygon with 9 corners.
/// @ingroup solids
struct Prism7 {};

/// A prism over a polygon with 10 corners.
/// @ingroup solids
struct Prism8 {};

/// A prism over a polygon with 11 corners.
/// @ingroup solids
struct Prism9 {};

/// A prism over a polygon with 12 corners.
/// @ingroup solids
struct Prism10 {};

/// A prism over a polygon with 13 corners.
/// @ingroup solids
struct Prism11 {};

/// A prism over a polygon with 14 corners.
/// @ingroup solids
struct Prism12 {};

/// A prism over a polygon with 15 corners.
/// @ingroup solids
struct Prism13 {};

/// A prism over a polygon with 16 corners.
/// @ingroup solids
struct Prism14 {};

/// A prism over a polygon with 17 corners.
/// @ingroup solids
struct Prism15 {};

/// A prism over a polygon with 18 corners.
/// @ingroup solids
struct Prism16 {};

/// A prism over a polygon with 19 corners.
/// @ingroup solids
struct Prism17 {};

/// A prism over a polygon with 20 corners.
/// @ingroup solids
struct Prism18 {};

/// A prism over a polygon with 21 corners.
/// @ingroup solids
struct Prism19 {};

/// A prism over a polygon with 22 corners.
/// @ingroup solids
struct Prism20 {};

/// Has a surface.
/// @tparam T The shape.
template <class T>
concept Surface = requires(T shape) { shape.area(); };

}  // namespace shapes

/// Lengths.
namespace units {

/// A length of 1 m.
/// @ingroup units
struct Unit1 {};

/// A length of 2 m.
/// @ingroup units
struct Unit2 {};

/// A length of 3 m.
/// @ingroup units
struct Unit3 {};

/// A length of 4 m.
/// @ingroup units
struct Unit4 {};

/// A length of 5 m.
/// @ingroup units
struct Unit5 {};

/// A length of 6 m.
/// @ingroup units
struct Unit6 {};

/// A length of 7 m.
/// @ingroup units
struct Unit7 {};

/// A length of 8 m.
/// @ingroup units
struct Unit8 {};

/// A length of 9 m.
/// @ingroup units
struct Unit9 {};

/// A length of 10 m.
/// @ingroup units
struct Unit10 {};

/// A length of 11 m.
/// @ingroup units
struct Unit11 {};

/// A length of 12 m.
/// @ingroup units
struct Unit12 {};

/// A length of 13 m.
/// @ingroup units
struct Unit13 {};

/// A length of 14 m.
/// @ingroup units
struct Unit14 {};

/// A length of 15 m.
/// @ingroup units
struct Unit15 {};

/// A length of 16 m.
/// @ingroup units
struct Unit16 {};

/// A length of 17 m.
/// @ingroup units
struct Unit17 {};

/// A length of 18 m.
/// @ingroup units
struct Unit18 {};

/// A length of 19 m.
/// @ingroup units
struct Unit19 {};

/// A length of 20 m.
/// @ingroup units
struct Unit20 {};

/// A length of 21 m.
/// @ingroup units
struct Unit21 {};

/// A length of 22 m.
/// @ingroup units
struct Unit22 {};

/// A length of 23 m.
/// @ingroup units
struct Unit23 {};

/// A length of 24 m.
/// @ingroup units
struct Unit24 {};

/// A length of 25 m.
/// @ingroup units
struct Unit25 {};

/// A length of 26 m.
/// @ingroup units
struct Unit26 {};

/// A length of 27 m.
/// @ingroup units
struct Unit27 {};

/// A length of 28 m.
/// @ingroup units
struct Unit28 {};

/// A length of 29 m.
/// @ingroup units
struct Unit29 {};

/// A length of 30 m.
/// @ingroup units
struct Unit30 {};

}  // namespace units

/// Tools without a topic.
namespace tools {

/// A pen that is 1 mm wide.
struct Pen1 {};

/// A pen that is 2 mm wide.
struct Pen2 {};

/// A pen that is 3 mm wide.
struct Pen3 {};

/// A pen that is 4 mm wide.
struct Pen4 {};

/// A pen that is 5 mm wide.
struct Pen5 {};

/// A pen that is 6 mm wide.
struct Pen6 {};

/// A pen that is 7 mm wide.
struct Pen7 {};

/// A pen that is 8 mm wide.
struct Pen8 {};

/// A pen that is 9 mm wide.
struct Pen9 {};

/// A pen that is 10 mm wide.
struct Pen10 {};

/// A pen that is 11 mm wide.
struct Pen11 {};

/// A pen that is 12 mm wide.
struct Pen12 {};

/// A pen that is 13 mm wide.
struct Pen13 {};

/// A pen that is 14 mm wide.
struct Pen14 {};

/// A pen that is 15 mm wide.
struct Pen15 {};

/// A pen that is 16 mm wide.
struct Pen16 {};

/// A pen that is 17 mm wide.
struct Pen17 {};

/// A pen that is 18 mm wide.
struct Pen18 {};

/// A pen that is 19 mm wide.
struct Pen19 {};

/// A pen that is 20 mm wide.
struct Pen20 {};

/// A pen that is 21 mm wide.
struct Pen21 {};

/// A pen that is 22 mm wide.
struct Pen22 {};

/// A pen that is 23 mm wide.
struct Pen23 {};

/// A pen that is 24 mm wide.
struct Pen24 {};

/// A pen that is 25 mm wide.
struct Pen25 {};

/// A pen that is 26 mm wide.
struct Pen26 {};

/// A pen that is 27 mm wide.
struct Pen27 {};

/// A pen that is 28 mm wide.
struct Pen28 {};

/// A pen that is 29 mm wide.
struct Pen29 {};

/// A pen that is 30 mm wide.
struct Pen30 {};

/// Draws with pen 1.
/// @param pen What to draw with.
void draw_1(Pen1 pen);

/// Draws with pen 2.
/// @param pen What to draw with.
void draw_2(Pen2 pen);

/// Draws with pen 3.
/// @param pen What to draw with.
void draw_3(Pen3 pen);

/// Draws with pen 4.
/// @param pen What to draw with.
void draw_4(Pen4 pen);

/// Draws with pen 5.
/// @param pen What to draw with.
void draw_5(Pen5 pen);

/// Draws with pen 6.
/// @param pen What to draw with.
void draw_6(Pen6 pen);

/// Draws with pen 7.
/// @param pen What to draw with.
void draw_7(Pen7 pen);

/// Draws with pen 8.
/// @param pen What to draw with.
void draw_8(Pen8 pen);

/// Draws with pen 9.
/// @param pen What to draw with.
void draw_9(Pen9 pen);

/// Draws with pen 10.
/// @param pen What to draw with.
void draw_10(Pen10 pen);

/// Draws with pen 11.
/// @param pen What to draw with.
void draw_11(Pen11 pen);

/// Draws with pen 12.
/// @param pen What to draw with.
void draw_12(Pen12 pen);

/// Draws with pen 13.
/// @param pen What to draw with.
void draw_13(Pen13 pen);

/// Draws with pen 14.
/// @param pen What to draw with.
void draw_14(Pen14 pen);

/// Draws with pen 15.
/// @param pen What to draw with.
void draw_15(Pen15 pen);

}  // namespace tools
