// The Freely image collection (Bible illustrations), offered as the "Bible" tab of the
// background picker through its chooser. Only a chosen image's ids, and whether its collection has
// 4K copies, are taken from the chooser: the image's URL is built here, so the chooser can't point
// the widget anywhere else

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

/** Fetch a collection image's largest copy, since the cover may be printed: the 4K one if its
 *  collection has them, else the full-size one. Throws for ids that couldn't be the collection's
 *  or a failed fetch */
export async function fetch_collection_image(collection_id:string, image_id:string,
        has_4k:boolean):Promise<File> {
    if (!valid_collection_ids(collection_id, image_id))
        throw new Error(`Not a collection image: ${collection_id}/${image_id}`)
    // The ids' characters are all safe in a path as they are, as the collection's URLs use them
    const file = has_4k ? '4k.jpg' : 'full.jpg'
    const response = await fetch(`${COLLECTION_ENDPOINT}${collection_id}/${image_id}/${file}`)
    if (!response.ok)
        throw new Error(`Collection image fetch failed: ${response.status}`)
    return new File([await response.blob()], `${image_id}.jpg`, {type: 'image/jpeg'})
}
