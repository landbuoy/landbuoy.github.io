// Hangable works for the 3D gallery: photos from assets/img and videos from the library.
(function (global) {
  var IMAGES = [
    "assets/img/ALL 1.png",
    "assets/img/ALL 2.png",
    "assets/img/ALL 3.png",
    "assets/img/ALL 4.png",
    "assets/img/ALL 5.png",
    "assets/img/ALL 6.png",
    "assets/img/ALL 7.png",
    "assets/img/kidpix03.jpg",
    "assets/img/new drawings ^_^.png",
    "assets/img/the flowers.png",
    "assets/img/rugs/20221214_010732.jpg",
    "assets/img/rugs/20221216_192838.jpg",
    "assets/img/rugs/20221216_192850.jpg",
    "assets/img/rugs/sketch with rug textures.png",
    "assets/img/gifs/ballet.webp",
    "assets/img/gifs/dancers01cap004.webp",
    "assets/img/gifs/dancy arms.webp",
    "assets/img/gifs/grass.webp",
    "assets/img/gifs/Hausaufgabe.webp",
    "assets/img/gifs/horses glyph.webp",
    "assets/img/gifs/mercuralia hack snag.webp",
    "assets/img/gifs/photonPlaygroundGlyph.webp",
    "assets/img/gifs/Bees/Bees 1.webp",
    "assets/img/gifs/Bees/Bees 2.webp",
    "assets/img/gifs/Bees/Bees 3.webp",
    "assets/img/songbirds/African_Grey_Hornbill.jpg",
    "assets/img/songbirds/Alpine_Chough.jpg",
    "assets/img/songbirds/Amazonian_Royal_Flycatcher.jpg",
    "assets/img/songbirds/Amazonian_Umbrellabird.jpg",
    "assets/img/songbirds/Australian_Magpie.jpg",
    "assets/img/songbirds/Blackcap.jpg",
    "assets/img/songbirds/Black_capped_Chickadee.jpg",
    "assets/img/songbirds/Black_throated_Blue_Warbler.jpg",
    "assets/img/songbirds/Blood_Pheasant.jpg",
    "assets/img/songbirds/Bluethroat.jpg",
    "assets/img/songbirds/Cirl_Bunting.jpg",
    "assets/img/songbirds/Common_Nightingale.jpg",
    "assets/img/songbirds/Common_Waxbill.jpg",
    "assets/img/songbirds/Eastern_Whipbird.jpg",
    "assets/img/songbirds/European_Robin.jpg",
    "assets/img/songbirds/Fiscal_Shrike.jpg",
    "assets/img/songbirds/Golden_Whistler.jpg",
    "assets/img/songbirds/Grey_Shrike_thrush.jpg",
    "assets/img/songbirds/Hermit_Thrush.jpg",
    "assets/img/songbirds/Himalayan_Bulbul.jpg",
    "assets/img/songbirds/Himalayan_Monal.jpg",
    "assets/img/songbirds/Himalayan_Rubythroat.jpg",
    "assets/img/songbirds/Hoatzin.jpg",
    "assets/img/songbirds/Lilac_breasted_Roller.jpg",
    "assets/img/songbirds/Musician_Wren.jpg",
    "assets/img/songbirds/Pallass_Leaf_Warbler.jpg",
    "assets/img/songbirds/Pied_Butcherbird.jpg",
    "assets/img/songbirds/Pine_Grosbeak.jpg",
    "assets/img/songbirds/Red_billed_Oxpecker.jpg",
    "assets/img/songbirds/Red_chested_Cuckoo.jpg",
    "assets/img/songbirds/Red_flanked_Bluetail.jpg",
    "assets/img/songbirds/Rose_breasted_Grosbeak.jpg",
    "assets/img/songbirds/Rufous_breasted_Accentor.jpg",
    "assets/img/songbirds/Rufous_Whistler.jpg",
    "assets/img/songbirds/Sardinian_Warbler.jpg",
    "assets/img/songbirds/Scarlet_Tanager.jpg",
    "assets/img/songbirds/Screaming_Piha.jpg",
    "assets/img/songbirds/Siberian_Accentor.jpg",
    "assets/img/songbirds/Siberian_Jay.jpg",
    "assets/img/songbirds/Siberian_Rubythroat.jpg",
    "assets/img/songbirds/Spixs_Guan.jpg",
    "assets/img/songbirds/Subalpine_Warbler.jpg",
    "assets/img/songbirds/Superb_Lyrebird.jpg",
    "assets/img/songbirds/Superb_Starling.jpg",
    "assets/img/songbirds/Thekla_Lark.jpg",
    "assets/img/songbirds/Veery.jpg",
    "assets/img/songbirds/White_bellied_Antbird.jpg",
    "assets/img/songbirds/White_browed_Rosefinch.jpg",
    "assets/img/songbirds/Wood_Thrush.jpg",
    "assets/img/songbirds/Yellow_billed_Hornbill.jpg"
  ];

  function titleFromSrc(src) {
    var base = String(src).split("/").pop().replace(/\.[^.]+$/, "");
    return base.replace(/[_-]+/g, " ");
  }

  function catalog() {
    var out = [];
    IMAGES.forEach(function (src) {
      out.push({ kind: "image", src: src, title: titleFromSrc(src) });
    });
    (global.VIDEO_LIBRARY || []).forEach(function (v) {
      if (!v || !v.src) return;
      if (v.kind === "image") {
        out.push({ kind: "image", src: v.src, title: v.title || titleFromSrc(v.src), w: v.w, h: v.h });
      } else {
        out.push({
          kind: "video",
          src: v.src,
          title: v.title || titleFromSrc(v.src),
          w: v.w,
          h: v.h,
          sound: !!v.sound
        });
      }
    });
    return out;
  }

  global.LandBuoyGalleryWorks = catalog;
})(window);
