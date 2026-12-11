from papermerge.core.features.auth.scopes import Scopes
from papermerge.core.tests.types import AuthTestClient


def test_citizen_category_scopes_declared():
    all_s = Scopes.all_scopes()
    assert Scopes.CITIZEN_CATEGORY_VIEW in all_s
    assert Scopes.CITIZEN_CATEGORY_CREATE in all_s
    assert Scopes.CITIZEN_CATEGORY_UPDATE in all_s
    assert Scopes.CITIZEN_CATEGORY_DELETE in all_s


async def test_citizen_category_crud_and_folder_assignment(
    auth_api_client: AuthTestClient,
    make_folder,
    user,
):
    create_resp = await auth_api_client.post(
        "/citizen-categories",
        json={"name": "Veterans", "description": "Veterans support"},
    )
    assert create_resp.status_code == 201, create_resp.json()
    category = create_resp.json()

    update_resp = await auth_api_client.patch(
        f"/citizen-categories/{category['id']}",
        json={"name": "Veterans updated", "description": "Updated description"},
    )
    assert update_resp.status_code == 200, update_resp.json()
    assert update_resp.json()["name"] == "Veterans updated"
    assert update_resp.json()["description"] == "Updated description"

    list_resp = await auth_api_client.get("/citizen-categories")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1
    assert list_resp.json()[0]["name"] == "Veterans updated"

    folder = await make_folder(title="Vet folder", user=user, parent=user.home_folder)
    assign_resp = await auth_api_client.put(
        f"/citizen-categories/folders/{folder.id}",
        json={"category_ids": [category["id"]]},
    )
    assert assign_resp.status_code == 200, assign_resp.json()
    assert len(assign_resp.json()) == 1

    folders_resp = await auth_api_client.get(
        f"/citizen-categories/{category['id']}/folders"
    )
    assert folders_resp.status_code == 200
    assert len(folders_resp.json()) == 1
    assert folders_resp.json()[0]["node_id"] == str(folder.id)


async def test_link_and_unlink_folders_from_category(
    auth_api_client: AuthTestClient,
    make_folder,
    user,
    db_session,
):
    from papermerge.core.features.msp.db.orm import Msp, MspType

    first = await auth_api_client.post(
        "/citizen-categories",
        json={"name": "Families"},
    )
    second = await auth_api_client.post(
        "/citizen-categories",
        json={"name": "Pensioners"},
    )
    assert first.status_code == 201
    assert second.status_code == 201
    category_a = first.json()["id"]
    category_b = second.json()["id"]

    folder = await make_folder(title="Child benefit", user=user, parent=user.home_folder)
    other = await make_folder(title="Plain folder", user=user, parent=user.home_folder)
    msp_type = MspType(name="Benefit type")
    db_session.add(msp_type)
    await db_session.flush()
    db_session.add(Msp(node_id=folder.id, msp_type_id=msp_type.id))
    await db_session.commit()

    catalog = await auth_api_client.get("/citizen-categories/msps")
    assert catalog.status_code == 200, catalog.text
    assert any(item["node_id"] == str(folder.id) for item in catalog.json())

    link_a = await auth_api_client.post(
        f"/citizen-categories/{category_a}/folders",
        json={"node_ids": [str(folder.id), str(folder.id)]},
    )
    assert link_a.status_code == 200, link_a.text
    link_b = await auth_api_client.post(
        f"/citizen-categories/{category_b}/folders",
        json={"node_ids": [str(folder.id), str(other.id)]},
    )
    assert link_b.status_code == 200, link_b.text

    again = await auth_api_client.post(
        f"/citizen-categories/{category_a}/folders",
        json={"node_ids": [str(folder.id)]},
    )
    assert again.status_code == 200

    assigned = await auth_api_client.get(f"/citizen-categories/folders/{folder.id}")
    assert assigned.status_code == 200
    assert {row["id"] for row in assigned.json()} == {category_a, category_b}

    listed = await auth_api_client.get(f"/citizen-categories/{category_a}/folders")
    assert [row["node_id"] for row in listed.json()] == [str(folder.id)]

    unlink = await auth_api_client.delete(
        f"/citizen-categories/{category_a}/folders/{folder.id}"
    )
    assert unlink.status_code == 204

    assigned_after = await auth_api_client.get(
        f"/citizen-categories/folders/{folder.id}"
    )
    assert [row["id"] for row in assigned_after.json()] == [category_b]
    empty = await auth_api_client.get(f"/citizen-categories/{category_a}/folders")
    assert empty.json() == []

    missing = await auth_api_client.delete(
        f"/citizen-categories/{category_a}/folders/{folder.id}"
    )
    assert missing.status_code == 404
