// The Freely image collection (Bible illustrations), offered as the "Bible" tab of the
// background picker through its chooser. Only a chosen image's ids, and whether its collection has
// 4K copies, are taken from the chooser: the image's URL is built here, so the chooser can't point
// the widget anywhere else

import type {BgImageLarge} from 'bookcover-web'

// The chooser's address, unless an embedding host gives its own (BgCollection.url)
export const COLLECTION_CHOOSER_URL = 'https://images.freely.giving/chooser/'

// Where the collection's images are served, as `{collection}/{image id}/{file}`
const COLLECTION_ENDPOINT = 'https://collection.images.freely.giving/'

// A collection id, and an image id ("{book}_{passage}" or "{theme}_{x}"), as the chooser may
// name them: no slashes or leading dots, so neither can step out of its place in the URL path
const COLLECTION_ID = /^[a-z0-9_-]{1,64}$/
const IMAGE_ID = /^[a-z0-9]+_[A-Za-z0-9:.$-]{1,100}$/

/** Whether ids from the chooser could be a collection image's */
export function valid_collection_ids(collection_id:string, image_id:string):boolean {
    return COLLECTION_ID.test(collection_id) && IMAGE_ID.test(image_id)
}

// The longer side of every 4K copy, in pixels
const LONGEST_SIDE_4K = 3840

/** A collection image's URL. Throws for ids that couldn't be the collection's */
function collection_image_url(collection_id:string, image_id:string, file:string):string {
    if (!valid_collection_ids(collection_id, image_id))
        throw new Error(`Not a collection image: ${collection_id}/${image_id}`)
    // The ids' characters are all safe in a path as they are, as the collection's URLs use them
    return `${COLLECTION_ENDPOINT}${collection_id}/${image_id}/${file}`
}

/** Where a collection image's largest copy is: the 4K one if its collection has them, else the
 *  full-size one, whose size varies */
export function collection_image_large(collection_id:string, image_id:string,
        has_4k:boolean):BgImageLarge {
    return has_4k
        ? {url: collection_image_url(collection_id, image_id, '4k.jpg'), longest_side: LONGEST_SIDE_4K}
        : {url: collection_image_url(collection_id, image_id, 'full.jpg')}
}

/** Where a collection image's smaller copy is, which previews render from */
export function collection_image_preview_url(collection_id:string, image_id:string):string {
    return collection_image_url(collection_id, image_id, 'decent.jpg')
}
